import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily } from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import { SettingsSheetModal, sharedStyles } from './SettingsShared';

export function ShopAndCashierDevicesSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const {
    theme,
    merchant,
    settings,
    authSession,
    connectedDevices,
    registeredDevices,
    socketState,
    updateSettings,
    saveMerchantProfile,
    authenticateOwner,
    requestOwnerOtp,
    verifyOwnerOtp,
    pairWithMerchantCode,
    revokeRegisteredDevice,
    refreshFromServer,
    showToast,
  } = useSoundbox();

  const isCashier = settings.deviceRole === 'cashier';

  const [deviceNameInput, setDeviceNameInput] = useState(settings.deviceName);
  const [pairingInput, setPairingInput] = useState('');
  const [fixedCodeInput, setFixedCodeInput] = useState('');
  const [ownerPinInput, setOwnerPinInput] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setDeviceNameInput(settings.deviceName);
    setPairingInput('');
    setFixedCodeInput('');
    setOwnerPinInput('');
    setPhoneInput(merchant.ownerPhone ? merchant.ownerPhone.replace(/^\+91/, '') : '');
    setOtpInput('');
    setOtpSentInfo(null);
  }, [visible, settings.deviceName, merchant.ownerPhone]);

  const handleSaveDeviceName = async () => {
    const cleanName = deviceNameInput.trim() || settings.deviceName;
    await updateSettings({ deviceName: cleanName });
    showToast('Device name updated', 'success');
    setTimeout(() => void refreshFromServer(), 150);
  };

  const handlePairShop = async () => {
    const cleanCode = pairingInput.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      showToast('Enter a 6-digit pairing code', 'error');
      return;
    }
    try {
      const paired = await pairWithMerchantCode(cleanCode);
      setPairingInput('');
      showToast(`Connected as Cashier: ${paired.businessName || 'Shop'}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Invalid pairing code', 'error');
    }
  };

  const handleSetFixedPairingCode = async () => {
    const cleanCode = fixedCodeInput.replace(/\D/g, '').trim();
    if (cleanCode.length !== 6) {
      showToast('Fixed pairing code must be exactly 6 digits', 'error');
      return;
    }
    try {
      await saveMerchantProfile({ pairingCode: cleanCode });
      setFixedCodeInput('');
      showToast(`Fixed pairing code set to ${cleanCode}`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not update fixed pairing code', 'error');
    }
  };

  const handleOwnerPinAction = async () => {
    const cleanPin = ownerPinInput.trim();
    if (cleanPin.length < 4) {
      showToast('Enter at least a 4-digit PIN', 'error');
      return;
    }
    try {
      if (settings.deviceRole === 'owner') {
        await saveMerchantProfile({ ownerPin: cleanPin });
        setOwnerPinInput('');
        showToast('Owner PIN saved for this account', 'success');
      } else {
        await authenticateOwner(cleanPin);
        setOwnerPinInput('');
        showToast('Owner session unlocked', 'success');
      }
    } catch (err: any) {
      showToast(err?.message || 'Invalid PIN', 'error');
    }
  };

  const handleRequestOtp = async () => {
    try {
      const res = await requestOwnerOtp(phoneInput);
      setOtpSentInfo(
        res.devOtpPreview
          ? `OTP sent (Dev preview: ${res.devOtpPreview})`
          : 'OTP sent to your mobile number'
      );
      showToast('OTP sent', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Could not send OTP', 'error');
    }
  };

  const handleVerifyOtp = async () => {
    try {
      await verifyOwnerOtp(
        phoneInput,
        otpInput,
        ownerPinInput.trim().length >= 4 ? ownerPinInput.trim() : undefined
      );
      setOtpInput('');
      setOtpSentInfo(null);
      showToast('Owner mobile verified', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Incorrect OTP', 'error');
    }
  };

  return (
    <SettingsSheetModal
      visible={visible}
      theme={theme}
      title={isCashier ? 'Connected Shop (Cashier)' : 'Shop & Cashier Devices'}
      onClose={onClose}
    >
      <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted, marginTop: 0 }]}>
        This Device Name
      </Text>
      <View style={sharedStyles.inlineRow}>
        <TextInput
          value={deviceNameInput}
          onChangeText={setDeviceNameInput}
          placeholder="e.g., Main Counter Phone"
          placeholderTextColor={theme.textMuted}
          style={[
            sharedStyles.input,
            { flex: 1, backgroundColor: theme.background, color: theme.text },
          ]}
        />
        <Pressable
          onPress={() => void handleSaveDeviceName()}
          style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
        >
          <Text style={sharedStyles.smallPrimaryBtnText}>Save</Text>
        </Pressable>
      </View>

      {isCashier ? (
        <>
          <View
            style={[
              styles.pairingBox,
              { backgroundColor: theme.primaryLight, marginTop: 14 },
            ]}
          >
            <View style={{ flex: 1 }}>
              <Text style={[styles.pairingLabel, { color: theme.primaryAccent }]}>
                CASHIER MODE • READ-ONLY LIVE SYNC
              </Text>
              <Text
                style={[
                  styles.pairingCode,
                  { color: theme.primaryAccent, fontSize: 18, letterSpacing: 0 },
                ]}
              >
                {merchant.businessName || 'Connected Shop'}
              </Text>
              <Text
                style={[
                  sharedStyles.toggleSub,
                  { color: theme.primaryAccent, marginTop: 2 },
                ]}
              >
                {socketState === 'connected'
                  ? `${Math.max(1, connectedDevices.length)} device live`
                  : socketState}
              </Text>
            </View>
          </View>

          <Text style={[sharedStyles.infoNote, { color: theme.textMuted }]}>
            You are signed in as a Cashier. Payment alerts and history sync live from the shop admin phone. Only the shop admin can change QR, pairing code, or permissions.
          </Text>

          <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
            Connect to a Different Shop Code
          </Text>
          <View style={sharedStyles.inlineRow}>
            <TextInput
              value={pairingInput}
              onChangeText={(t) => setPairingInput(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="6-digit cashier pairing code"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.background, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => void handlePairShop()}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Pair</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <>
          <View
            style={[
              styles.pairingBox,
              { backgroundColor: theme.primaryLight, marginTop: 14 },
            ]}
          >
            <View>
              <Text style={[styles.pairingLabel, { color: theme.primaryAccent }]}>
                FIXED PAIRING CODE (SAME QR • NO EXPIRY)
              </Text>
              <Text style={[styles.pairingCode, { color: theme.primaryAccent }]}>
                {merchant.pairingCode || '------'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Pressable
                onPress={async () => {
                  if (!merchant.pairingCode) return;
                  await Clipboard.setStringAsync(merchant.pairingCode);
                  showToast('Fixed pairing code copied', 'success');
                }}
                style={[styles.copyChip, { backgroundColor: theme.surface }]}
              >
                <MaterialCommunityIcons
                  name="content-copy"
                  size={15}
                  color={theme.primaryAccent}
                />
              </Pressable>
              <Pressable
                onPress={() =>
                  void saveMerchantProfile({ regeneratePairingCode: true }).catch((err: any) =>
                    showToast(err?.message || 'Could not rotate pairing code', 'error')
                  )
                }
                style={[styles.copyChip, { backgroundColor: theme.surface }]}
              >
                <MaterialCommunityIcons
                  name="refresh"
                  size={15}
                  color={theme.primaryAccent}
                />
              </Pressable>
            </View>
          </View>

          <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
            Set Custom Fixed Pairing Code (Optional)
          </Text>
          <View style={sharedStyles.inlineRow}>
            <TextInput
              value={fixedCodeInput}
              onChangeText={(t) => setFixedCodeInput(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="Set 6-digit fixed code"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.background, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => void handleSetFixedPairingCode()}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Set Code</Text>
            </Pressable>
          </View>

          {registeredDevices.some((d) => !d.revoked && d.deviceId !== authSession.deviceId) ? (
            <>
              <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
                Linked Cashier & Counter Devices
              </Text>
              {registeredDevices
                .filter((d) => !d.revoked && d.deviceId !== authSession.deviceId)
                .map((d) => (
                  <View
                    key={d.deviceId}
                    style={[styles.deviceRow, { borderBottomColor: theme.hairline }]}
                  >
                    <MaterialCommunityIcons
                      name="cellphone-key"
                      size={18}
                      color={theme.primaryAccent}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.deviceName, { color: theme.text }]}>
                        {d.deviceName} ({d.role})
                      </Text>
                      {d.lastPermissionStatus ? (
                        <Text style={[sharedStyles.toggleSub, { color: theme.textMuted }]}>
                          Listener: {d.lastPermissionStatus}
                          {d.backgroundStatus ? ` • Background: ${d.backgroundStatus}` : ''}
                        </Text>
                      ) : null}
                    </View>
                    <Pressable
                      onPress={() => void revokeRegisteredDevice(d.deviceId)}
                      style={[styles.revokeBtn, { backgroundColor: theme.dangerLight }]}
                    >
                      <Text style={[styles.revokeBtnText, { color: theme.danger }]}>
                        Revoke
                      </Text>
                    </Pressable>
                  </View>
                ))}
            </>
          ) : null}

          <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
            Switch to Another Shop via Cashier Pairing Code
          </Text>
          <View style={sharedStyles.inlineRow}>
            <TextInput
              value={pairingInput}
              onChangeText={(t) => setPairingInput(t.replace(/\D/g, '').slice(0, 6))}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="6-digit fixed pairing code"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.background, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => void handlePairShop()}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Pair</Text>
            </Pressable>
          </View>

          <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
            Phone OTP Verification
          </Text>
          <View style={sharedStyles.inlineRow}>
            <TextInput
              value={phoneInput}
              onChangeText={setPhoneInput}
              keyboardType="phone-pad"
              placeholder="10-digit mobile"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.background, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => void handleRequestOtp()}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Send OTP</Text>
            </Pressable>
          </View>
          {otpSentInfo ? (
            <Text style={[styles.otpHint, { color: theme.success }]}>{otpSentInfo}</Text>
          ) : null}
          <View style={[sharedStyles.inlineRow, { marginTop: 8 }]}>
            <TextInput
              value={otpInput}
              onChangeText={setOtpInput}
              keyboardType="number-pad"
              placeholder="6-digit OTP"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.background, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => void handleVerifyOtp()}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Verify</Text>
            </Pressable>
          </View>

          <Text style={[sharedStyles.sectionLabel, { color: theme.textMuted }]}>
            Owner PIN
          </Text>
          <View style={sharedStyles.inlineRow}>
            <TextInput
              value={ownerPinInput}
              onChangeText={setOwnerPinInput}
              keyboardType="number-pad"
              secureTextEntry
              placeholder="4-6 digit owner PIN"
              placeholderTextColor={theme.textMuted}
              style={[
                sharedStyles.input,
                { flex: 1, backgroundColor: theme.background, color: theme.text },
              ]}
            />
            <Pressable
              onPress={() => void handleOwnerPinAction()}
              style={[sharedStyles.smallPrimaryBtn, { backgroundColor: theme.primary }]}
            >
              <Text style={sharedStyles.smallPrimaryBtnText}>Save PIN</Text>
            </Pressable>
          </View>
          <Text style={[sharedStyles.infoNote, { color: theme.textMuted }]}>
            {merchant.vpa
              ? `Same QR Auto-Sync: Another Admin phone scanning your Shop QR joins this cloud channel${
                  merchant.hasOwnerPin
                    ? ' after entering your Owner PIN.'
                    : ' (set an Owner PIN above if you want to lock admin QR setup).'
                }`
              : 'Cashier devices pair instantly using your 6-digit fixed pairing code above.'}
          </Text>
        </>
      )}
    </SettingsSheetModal>
  );
}

const styles = StyleSheet.create({
  pairingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: 16,
    padding: 14,
    marginBottom: 8,
  },
  pairingLabel: {
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
  },
  pairingCode: {
    fontSize: 24,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 3,
    marginTop: 2,
  },
  copyChip: {
    padding: 9,
    borderRadius: 99,
  },
  deviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  deviceName: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  revokeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  revokeBtnText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  otpHint: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
    marginTop: 6,
  },
});
