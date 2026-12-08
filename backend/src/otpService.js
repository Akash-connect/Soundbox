import crypto from 'node:crypto';
import { logger } from './logger.js';

const OTP_TTL_SECONDS = 300;
const MAX_ATTEMPTS = 5;

export function normalizeIndianPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  if (digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  return null;
}

export class OtpService {
  constructor({ redis = null, msg91AuthKey = '', isProduction = false } = {}) {
    this.redis = redis;
    this.msg91AuthKey = msg91AuthKey;
    this.isProduction = isProduction;
    this.memoryStore = new Map();
  }

  _key(phone, merchantId) {
    return `soundbox:otp:${merchantId}:${phone}`;
  }

  _hashOtp(phone, otp) {
    return crypto.createHash('sha256').update(`${phone}:${otp}`).digest('hex');
  }

  async requestOtp({ phone, merchantId }) {
    if (!merchantId) {
      throw new Error('merchantId is required');
    }
    const normalized = normalizeIndianPhone(phone);
    if (!normalized) {
      throw new Error('Enter a valid 10-digit mobile number');
    }

    const otp = String(crypto.randomInt(100000, 999999));
    const record = {
      hash: this._hashOtp(normalized, otp),
      attempts: 0,
      expiresAt: Date.now() + OTP_TTL_SECONDS * 1000,
    };

    const key = this._key(normalized, merchantId);
    if (this.redis) {
      await this.redis.set(key, JSON.stringify(record), 'EX', OTP_TTL_SECONDS);
    } else {
      this.memoryStore.set(key, record);
    }

    if (this.msg91AuthKey) {
      await fetch('https://control.msg91.com/api/v5/otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          authkey: this.msg91AuthKey,
        },
        body: JSON.stringify({
          mobile: normalized.replace('+', ''),
          otp,
        }),
      }).catch((err) => {
        logger.warn({ err: err.message }, 'MSG91 SMS delivery failed');
      });
    } else {
      logger.info({ phone: normalized, merchantId }, 'OTP generated (dev SMS provider)');
    }

    return {
      phone: normalized,
      expiresInSeconds: OTP_TTL_SECONDS,
      ...(this.isProduction ? {} : { devOtpPreview: otp }),
    };
  }

  async verifyOtp({ phone, otp, merchantId }) {
    if (!merchantId) {
      return { valid: false, reason: 'merchantId is required' };
    }
    const normalized = normalizeIndianPhone(phone);
    if (!normalized || !otp) {
      return { valid: false, reason: 'Phone and OTP are required' };
    }

    const key = this._key(normalized, merchantId);
    let record = null;
    if (this.redis) {
      const raw = await this.redis.get(key);
      record = raw ? JSON.parse(raw) : null;
    } else {
      record = this.memoryStore.get(key) || null;
    }

    if (!record || record.expiresAt < Date.now()) {
      return { valid: false, reason: 'OTP expired or not requested' };
    }

    if (record.attempts >= MAX_ATTEMPTS) {
      return { valid: false, reason: 'Too many invalid OTP attempts' };
    }

    const candidateHash = this._hashOtp(normalized, String(otp).trim());
    const bufA = Buffer.from(candidateHash, 'hex');
    const bufB = Buffer.from(record.hash, 'hex');
    const matches = bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);

    if (!matches) {
      record.attempts += 1;
      if (this.redis) {
        const ttl = Math.max(1, Math.ceil((record.expiresAt - Date.now()) / 1000));
        await this.redis.set(key, JSON.stringify(record), 'EX', ttl);
      } else {
        this.memoryStore.set(key, record);
      }
      return { valid: false, reason: 'Incorrect OTP' };
    }

    if (this.redis) {
      await this.redis.del(key);
    } else {
      this.memoryStore.delete(key);
    }

    return { valid: true, phone: normalized };
  }
}
