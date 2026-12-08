import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePermissionDashboard,
  getOemBatteryGuidance,
} from '../src/utils/permissionDashboard.ts';

test('reports Checking statuses while diagnostics are in flight', () => {
  const res = evaluatePermissionDashboard({
    platform: 'android',
    checking: true,
    isCashier: false,
    isSoundboxActive: true,
    foregroundServiceEnabled: true,
    androidListenerStatus: 'denied',
    isListenerBound: false,
    batteryOptimizedOff: false,
    appNotificationsGranted: false,
    overlayGranted: false,
    foregroundServiceRunning: false,
    smsPermissionGranted: false,
    sensitiveRedactedSeen: false,
    socketState: 'disconnected',
  });

  assert.equal(res.items.length, 5);
  assert.ok(res.items.every((item) => item.status === 'Checking'));
  assert.equal(res.actionNeededCount, 0);
});

test('flags denied Notification Access and restricted Battery Optimization accurately without fake grants', () => {
  const res = evaluatePermissionDashboard({
    platform: 'android',
    checking: false,
    isCashier: false,
    isSoundboxActive: true,
    foregroundServiceEnabled: true,
    androidListenerStatus: 'denied',
    isListenerBound: false,
    batteryOptimizedOff: false,
    appNotificationsGranted: false,
    overlayGranted: false,
    foregroundServiceRunning: false,
    smsPermissionGranted: false,
    sensitiveRedactedSeen: false,
    socketState: 'connected',
    manufacturer: 'Xiaomi',
    sdkInt: 34,
  });

  const byId = Object.fromEntries(res.items.map((i) => [i.id, i]));
  assert.equal(byId.notificationAccess.status, 'Not Enabled');
  assert.equal(byId.batteryOptimization.status, 'Restricted');
  assert.equal(byId.appNotifications.status, 'Optional');
  assert.equal(byId.displayOverApps.status, 'Optional');
  assert.equal(byId.backgroundStatus.status, 'Not Enabled');
  assert.equal(res.actionNeededCount, 3);
  assert.equal(res.telemetry.permissionStatus, 'denied');
  assert.equal(res.telemetry.backgroundStatus, 'disabled');
  assert.ok(byId.batteryOptimization.troubleshooting.includes('MIUI'));
});

test('detects later NotificationListener revocation vs granted-but-unbound state and healthy Android 13+ state', () => {
  // Granted in Android Settings, but OS paused binding
  const paused = evaluatePermissionDashboard({
    platform: 'android',
    checking: false,
    isCashier: false,
    isSoundboxActive: true,
    foregroundServiceEnabled: true,
    androidListenerStatus: 'authorized',
    isListenerBound: false,
    batteryOptimizedOff: true,
    appNotificationsGranted: true,
    overlayGranted: false,
    foregroundServiceRunning: true,
    smsPermissionGranted: true,
    sensitiveRedactedSeen: false,
    socketState: 'connected',
    sdkInt: 34,
  });

  const pausedById = Object.fromEntries(paused.items.map((i) => [i.id, i]));
  assert.equal(pausedById.notificationAccess.status, 'Restricted');
  assert.equal(pausedById.notificationAccess.actionLabel, 'Reconnect');
  assert.equal(pausedById.backgroundStatus.status, 'Restricted');
  assert.equal(paused.telemetry.permissionStatus, 'restricted');

  // Fully healthy owner device on Android 14
  const healthy = evaluatePermissionDashboard({
    platform: 'android',
    checking: false,
    isCashier: false,
    isSoundboxActive: true,
    foregroundServiceEnabled: true,
    androidListenerStatus: 'authorized',
    isListenerBound: true,
    batteryOptimizedOff: true,
    appNotificationsGranted: true,
    overlayGranted: false,
    foregroundServiceRunning: true,
    smsPermissionGranted: true,
    sensitiveRedactedSeen: false,
    socketState: 'connected',
    sdkInt: 34,
  });

  const healthyById = Object.fromEntries(healthy.items.map((i) => [i.id, i]));
  assert.equal(healthyById.notificationAccess.status, 'Enabled');
  assert.equal(healthyById.batteryOptimization.status, 'Enabled');
  assert.equal(healthyById.appNotifications.status, 'Enabled');
  assert.equal(healthyById.displayOverApps.status, 'Optional');
  assert.equal(healthyById.backgroundStatus.status, 'Enabled');
  assert.equal(healthy.actionNeededCount, 0);
  assert.equal(healthy.telemetry.permissionStatus, 'authorized');
  assert.equal(healthy.telemetry.backgroundStatus, 'enabled');

  // Cashier device treats Notification Access as Optional while checking battery & background status
  const cashier = evaluatePermissionDashboard({
    platform: 'android',
    checking: false,
    isCashier: true,
    isSoundboxActive: true,
    foregroundServiceEnabled: true,
    androidListenerStatus: 'denied',
    isListenerBound: false,
    batteryOptimizedOff: true,
    appNotificationsGranted: true,
    overlayGranted: false,
    foregroundServiceRunning: true,
    smsPermissionGranted: false,
    sensitiveRedactedSeen: false,
    socketState: 'connected',
    sdkInt: 33,
  });

  const cashierById = Object.fromEntries(cashier.items.map((i) => [i.id, i]));
  assert.equal(cashierById.notificationAccess.status, 'Optional');
  assert.equal(cashierById.backgroundStatus.status, 'Enabled');
  assert.equal(cashier.actionNeededCount, 0);
  assert.ok(getOemBatteryGuidance('OnePlus').includes('OxygenOS'));
});
