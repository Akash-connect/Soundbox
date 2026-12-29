import { WebSocketServer, WebSocket } from 'ws';
import crypto from 'node:crypto';
import Redis from 'ioredis';
import { logger } from './logger.js';

const REDIS_CHANNEL = 'soundbox:ws:events';

export class SoundboxWsHub {
  constructor({ redisUrl = '' } = {}) {
    this.wss = null;
    this.clients = new Map();
    this.heartbeatTimer = null;
    this.authValidator = null;
    this.onDeviceTouch = null;
    this.redisUrl = redisUrl;
    this.pub = null;
    this.sub = null;
  }

  async initPubSub() {
    if (!this.redisUrl) return;
    this.pub = new Redis(this.redisUrl, { maxRetriesPerRequest: 3 });
    this.sub = new Redis(this.redisUrl, { maxRetriesPerRequest: 3 });

    await this.sub.subscribe(REDIS_CHANNEL);
    this.sub.on('message', (_channel, raw) => {
      try {
        const event = JSON.parse(raw);
        if (event.type === 'PAYMENT_RECEIVED') {
          this._deliverLocalPayment(event.merchantId, event.transaction);
        } else if (event.type === 'DEVICE_REVOKED') {
          this._disconnectLocalDevice(event.deviceId);
        } else if (event.type === 'DEVICE_ASSIGNED_QR') {
          this._deliverLocalQrAssigned(event.deviceId, event.payload);
        } else if (event.type === 'DEVICE_SETTINGS_UPDATED') {
          this._deliverLocalDeviceSettings(event.deviceId, event.payload);
        }
      } catch (err) {
        logger.warn({ err: err.message }, 'Malformed Redis Pub/Sub payload');
      }
    });
  }

  attach(server, { authValidator, onDeviceTouch } = {}) {
    this.authValidator = authValidator || null;
    this.onDeviceTouch = typeof onDeviceTouch === 'function' ? onDeviceTouch : null;
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', async (ws, req) => {
      const url = new URL(req.url || '/ws', 'http://localhost');
      const requestedMerchantId = (url.searchParams.get('merchantId') || '').trim();
      const deviceName = (url.searchParams.get('deviceName') || 'Merchant Phone').trim();
      const role = (url.searchParams.get('role') || 'owner').trim();
      const deviceId = (url.searchParams.get('deviceId') || '').trim();
      const token = (url.searchParams.get('token') || '').trim();

      let merchantId = requestedMerchantId;
      let resolvedRole = role;
      let resolvedDeviceId = deviceId;
      let reassignedAssignment = null;

      if (this.authValidator) {
        const auth = await this.authValidator({
          token,
          merchantId: requestedMerchantId,
        });
        if (!auth.allowed) {
          this._send(ws, { type: 'ERROR', error: auth.reason || 'Unauthorized' });
          ws.close(4401, auth.reason || 'Unauthorized');
          return;
        }
        if (auth.merchantId) merchantId = auth.merchantId;
        if (auth.role) resolvedRole = auth.role;
        if (auth.deviceId) resolvedDeviceId = auth.deviceId;
        if (auth.reassignedAssignment) reassignedAssignment = auth.reassignedAssignment;
      }

      if (!merchantId) {
        this._send(ws, { type: 'ERROR', error: 'merchantId is required' });
        ws.close(4400, 'merchantId is required');
        return;
      }

      const clientInfo = {
        id: crypto.randomUUID(),
        deviceId: resolvedDeviceId || null,
        ws,
        merchantId,
        extraMerchantIds: new Set(),
        deviceName,
        role: resolvedRole,
        isAlive: true,
        connectedAt: new Date().toISOString(),
      };

      this.clients.set(ws, clientInfo);
      if (clientInfo.deviceId && this.onDeviceTouch) {
        this.onDeviceTouch(clientInfo.deviceId);
      }
      this._send(ws, {
        type: 'CONNECTED',
        clientId: clientInfo.id,
        merchantId,
        role: resolvedRole,
        serverTime: new Date().toISOString(),
      });
      if (reassignedAssignment) {
        this._send(ws, {
          type: 'DEVICE_ASSIGNED_QR',
          ...reassignedAssignment,
        });
      }
      this.broadcastPresence(merchantId);

      ws.on('pong', () => {
        clientInfo.isAlive = true;
      });

      ws.on('message', async (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg?.type === 'SUBSCRIBE' && msg.merchantId) {
            const nextMerchantId = String(msg.merchantId).trim();
            if (this.authValidator) {
              const auth = await this.authValidator({
                token: msg.token || token,
                merchantId: nextMerchantId,
              });
              if (!auth.allowed) {
                this._send(ws, { type: 'ERROR', error: auth.reason || 'Unauthorized' });
                return;
              }
            }
            const prevMerchant = clientInfo.merchantId;
            clientInfo.merchantId = nextMerchantId;
            if (msg.deviceName) clientInfo.deviceName = String(msg.deviceName).trim();
            if (msg.role) clientInfo.role = String(msg.role).trim();
            if (prevMerchant !== clientInfo.merchantId) {
              this.broadcastPresence(prevMerchant);
            }
            this.broadcastPresence(clientInfo.merchantId);
          } else if (msg?.type === 'SUBSCRIBE_MULTI' && Array.isArray(msg.channels)) {
            const addedMerchantIds = [];
            for (const item of msg.channels.slice(0, 30)) {
              const targetMerchantId = String(item?.merchantId || '').trim();
              if (!targetMerchantId || targetMerchantId === clientInfo.merchantId) continue;
              if (this.authValidator) {
                const auth = await this.authValidator({
                  token: item?.token || token,
                  merchantId: targetMerchantId,
                });
                if (!auth.allowed) continue;
              }
              if (!clientInfo.extraMerchantIds.has(targetMerchantId)) {
                clientInfo.extraMerchantIds.add(targetMerchantId);
                addedMerchantIds.push(targetMerchantId);
              }
            }
            this._send(ws, {
              type: 'SUBSCRIBED_MULTI',
              merchantIds: [clientInfo.merchantId, ...Array.from(clientInfo.extraMerchantIds)],
            });
            for (const mId of addedMerchantIds) {
              this.broadcastPresence(mId);
            }
          } else if (msg?.type === 'PING') {
            if (clientInfo.deviceId && this.onDeviceTouch) {
              this.onDeviceTouch(clientInfo.deviceId);
            }
            this._send(ws, { type: 'PONG', serverTime: new Date().toISOString() });
          }
        } catch {
          // Ignore malformed frames
        }
      });

      ws.on('close', () => {
        const closed = this.clients.get(ws);
        this.clients.delete(ws);
        if (closed) {
          this.broadcastPresence(closed.merchantId);
          if (closed.extraMerchantIds) {
            for (const mId of closed.extraMerchantIds) {
              if (mId !== closed.merchantId) {
                this.broadcastPresence(mId);
              }
            }
          }
        }
      });
    });

    this.heartbeatTimer = setInterval(() => {
      for (const [ws, info] of this.clients.entries()) {
        if (!info.isAlive) {
          ws.terminate();
          this.clients.delete(ws);
          this.broadcastPresence(info.merchantId);
          if (info.extraMerchantIds) {
            for (const mId of info.extraMerchantIds) {
              if (mId !== info.merchantId) {
                this.broadcastPresence(mId);
              }
            }
          }
          continue;
        }
        info.isAlive = false;
        ws.ping();
      }
    }, 25000);
  }

  _disconnectLocalDevice(deviceId) {
    if (!deviceId) return;
    for (const [ws, info] of this.clients.entries()) {
      if (info.deviceId === deviceId) {
        this._send(ws, { type: 'DEVICE_REVOKED' });
        ws.close(4403, 'Device access revoked');
        this.clients.delete(ws);
        this.broadcastPresence(info.merchantId);
      }
    }
  }

  disconnectDevice(deviceId) {
    if (!deviceId) return;
    if (this.pub) {
      void this.pub.publish(
        REDIS_CHANNEL,
        JSON.stringify({ type: 'DEVICE_REVOKED', deviceId })
      );
    } else {
      this._disconnectLocalDevice(deviceId);
    }
  }

  _deliverLocalQrAssigned(deviceId, payload) {
    if (!deviceId || !payload?.merchant?.merchantId) return;
    const nextMerchantId = payload.merchant.merchantId;
    for (const info of this.clients.values()) {
      if (info.deviceId === deviceId) {
        const prevMerchantId = info.merchantId;
        this._send(info.ws, {
          type: 'DEVICE_ASSIGNED_QR',
          ...payload,
        });
        info.merchantId = nextMerchantId;
        if (info.extraMerchantIds) {
          info.extraMerchantIds.clear();
        }
        if (prevMerchantId && prevMerchantId !== nextMerchantId) {
          this.broadcastPresence(prevMerchantId);
        }
        this.broadcastPresence(nextMerchantId);
      }
    }
  }

  notifyDeviceQrAssigned(deviceId, payload) {
    if (!deviceId || !payload?.merchant?.merchantId) return;
    if (this.pub) {
      void this.pub.publish(
        REDIS_CHANNEL,
        JSON.stringify({ type: 'DEVICE_ASSIGNED_QR', deviceId, payload })
      );
    } else {
      this._deliverLocalQrAssigned(deviceId, payload);
    }
  }

  _deliverLocalDeviceSettings(deviceId, payload) {
    if (!deviceId) return;
    for (const info of this.clients.values()) {
      if (info.deviceId === deviceId) {
        this._send(info.ws, {
          type: 'DEVICE_SETTINGS_UPDATED',
          deviceId,
          ...payload,
        });
      }
    }
  }

  notifyDeviceSettingsUpdated(deviceId, payload) {
    if (!deviceId) return;
    if (this.pub) {
      void this.pub.publish(
        REDIS_CHANNEL,
        JSON.stringify({ type: 'DEVICE_SETTINGS_UPDATED', deviceId, payload })
      );
    } else {
      this._deliverLocalDeviceSettings(deviceId, payload);
    }
  }

  async close() {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
    this.clients.clear();
    if (this.sub) {
      await this.sub.quit().catch(() => {});
      this.sub = null;
    }
    if (this.pub) {
      await this.pub.quit().catch(() => {});
      this.pub = null;
    }
  }

  _send(ws, payload) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  _clientHasMerchant(info, merchantId) {
    if (!info || !merchantId) return false;
    if (info.merchantId === merchantId) return true;
    return Boolean(info.extraMerchantIds && info.extraMerchantIds.has(merchantId));
  }

  getConnectedDevices(merchantId) {
    const byKey = new Map();
    for (const info of this.clients.values()) {
      if (this._clientHasMerchant(info, merchantId) && info.ws.readyState === WebSocket.OPEN) {
        const key = info.deviceId || info.id;
        byKey.set(key, {
          id: info.id,
          deviceId: info.deviceId,
          deviceName: info.deviceName,
          role: info.role,
          connectedAt: info.connectedAt,
        });
      }
    }
    return Array.from(byKey.values());
  }

  broadcastPresence(merchantId) {
    const devices = this.getConnectedDevices(merchantId);
    for (const info of this.clients.values()) {
      if (this._clientHasMerchant(info, merchantId)) {
        this._send(info.ws, {
          type: 'DEVICE_PRESENCE',
          merchantId,
          devices,
        });
      }
    }
  }

  _deliverLocalPayment(merchantId, transaction) {
    let delivered = 0;
    const payload = {
      type: 'PAYMENT_RECEIVED',
      merchantId,
      transaction,
      serverTime: new Date().toISOString(),
    };
    for (const info of this.clients.values()) {
      if (this._clientHasMerchant(info, merchantId) && info.ws.readyState === WebSocket.OPEN) {
        this._send(info.ws, payload);
        delivered += 1;
      }
    }
    return delivered;
  }

  broadcastPayment(merchantId, transaction) {
    if (this.pub) {
      void this.pub.publish(
        REDIS_CHANNEL,
        JSON.stringify({ type: 'PAYMENT_RECEIVED', merchantId, transaction })
      );
      return this.getConnectedDevices(merchantId).length;
    }
    return this._deliverLocalPayment(merchantId, transaction);
  }
}
