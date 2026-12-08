import React, { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import ViewShot, { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import * as Brightness from 'expo-brightness';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  FontFamily,
  cardShadowStyle,
  formatINR,
  tabularNumsStyle,
} from '@/src/constants/theme';
import {
  QR_PROVIDER_APP_GROUPS,
  buildUpiQrUri,
  inferQrProviderFromVpa,
  parseUpiQrUri,
} from '@/src/utils/upiParser';
import { QrPinRequiredError } from '@/src/services/soundboxApi';
import { QrScannerModal } from '@/src/components/QrScannerModal';

export default function QrStandeeScreen() {
  const {
    isSignedIn,
    theme,
    merchant,
    settings,
    summary,
    connectedDevices,
    socketState,
    latestArrival,
    saveMerchantProfile,
    signInWithQr,
    showToast,
  } = useSoundbox();
  const isCashier = settings.deviceRole === 'cashier';
  const standeeRef = useRef<React.ComponentRef<typeof ViewShot> | null>(null);
  const prevBrightnessRef = useRef<number | null>(null);
  const resumeEditAfterScanRef = useRef(false);

  const [fixedAmount, setFixedAmount] = useState('');
  const [showAmountModal, setShowAmountModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showFullscreen, setShowFullscreen] = useState(false);

  const [draftName, setDraftName] = useState(merchant.businessName);
  const [draftVpa, setDraftVpa] = useState(merchant.vpa);
  const [draftMc, setDraftMc] = useState(merchant.merchantCode || '');
  const [draftRawQrUri, setDraftRawQrUri] = useState<string | undefined>(merchant.rawQrUri);
  const [draftLast4, setDraftLast4] = useState(merchant.linkedAccountLast4 || '');
  const [draftAllowedPackages, setDraftAllowedPackages] = useState<string[] | undefined>(
    merchant.qrAllowedPackages
  );
  const [draftOwnerPin, setDraftOwnerPin] = useState('');
  const [pinRequiredMsg, setPinRequiredMsg] = useState<string | null>(null);
  const [importUri, setImportUri] = useState('');

  const activeProviderLabel = useMemo(() => {
    if (merchant.qrAllowedPackages && merchant.qrAllowedPackages.length > 0) {
      const match = QR_PROVIDER_APP_GROUPS.find(
        (g) => g.packages.join(',') === merchant.qrAllowedPackages?.join(',')
      );
      if (match) return match.label;
    }
    return inferQrProviderFromVpa(merchant.vpa).label;
  }, [merchant.vpa, merchant.qrAllowedPackages]);

  const draftInferredProvider = useMemo(
    () => inferQrProviderFromVpa(draftVpa),
    [draftVpa]
  );

  const parsedAmount = Number(fixedAmount);

  const qrValue = useMemo(() => {
    if (!merchant.vpa || !merchant.vpa.includes('@')) return '';
    return buildUpiQrUri({
      vpa: merchant.vpa,
      businessName: merchant.businessName,
      merchantCode: merchant.merchantCode,
      rawQrUri: merchant.rawQrUri,
      amount:
        Number.isFinite(parsedAmount) && parsedAmount > 0
          ? parsedAmount
          : undefined,
    });
  }, [merchant, parsedAmount]);

  const openDeskKioskMode = async () => {
    setShowFullscreen(true);
    if (Platform.OS !== 'web') {
      try {
        prevBrightnessRef.current = await Brightness.getBrightnessAsync();
        await Brightness.setBrightnessAsync(1);
      } catch {
        // Ignore if brightness permission unavailable
      }
    }
  };

  const closeDeskKioskMode = async () => {
    setShowFullscreen(false);
    if (Platform.OS !== 'web' && prevBrightnessRef.current !== null) {
      try {
        await Brightness.setBrightnessAsync(prevBrightnessRef.current);
      } catch {
        // Ignore
      }
      prevBrightnessRef.current = null;
    }
  };

  const handleCopy = async () => {
    if (!merchant.vpa) return;
    await Clipboard.setStringAsync(merchant.vpa);
    void Haptics.selectionAsync().catch(() => {});
    showToast(`Copied UPI ID: ${merchant.vpa}`, 'success');
  };

  const handleSharePoster = async () => {
    if (Platform.OS === 'web' || !standeeRef.current) {
      await Share.share({
        message: `Pay ${merchant.businessName} via UPI: ${merchant.vpa}\n${qrValue}`,
      });
      return;
    }
    try {
      const uri = await captureRef(standeeRef, {
        format: 'png',
        quality: 1,
        result: 'tmpfile',
      });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'image/png',
          dialogTitle: `${merchant.businessName} Universal UPI Standee`,
        });
      } else {
        await Share.share({ message: `Pay ${merchant.businessName}: ${merchant.vpa}` });
      }
    } catch {
      await Share.share({ message: `Pay ${merchant.businessName}: ${merchant.vpa}` });
    }
  };

  const handleImportUpiUri = () => {
    const parsed = parseUpiQrUri(importUri);
    if (!parsed) {
      showToast('Paste a valid upi://pay?pa=... link', 'error');
      return;
    }
    setDraftVpa(parsed.vpa);
    if (parsed.businessName) setDraftName(parsed.businessName);
    setDraftMc(parsed.merchantCode || '');
    setDraftRawQrUri(parsed.rawQrUri);
    setDraftAllowedPackages(undefined);
    setImportUri('');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {}
    );
    showToast(`Imported ${parsed.vpa}`, 'success');
  };

  const handleSaveProfile = async () => {
    const cleanVpa = draftVpa.trim();
    if (!cleanVpa.includes('@')) {
      showToast('Enter a valid UPI ID (name@bank)', 'error');
      return;
    }
    const cleanName = draftName.trim() || cleanVpa.split('@')[0] || 'Merchant';
    const cleanPin = draftOwnerPin.trim();
    if (cleanPin.length > 0 && cleanPin.length < 4) {
      showToast('Owner PIN must be at least 4 digits', 'error');
      return;
    }
    try {
      setPinRequiredMsg(null);
      await saveMerchantProfile({
        businessName: cleanName,
        vpa: cleanVpa,
        merchantCode: draftMc.trim(),
        rawQrUri: draftRawQrUri,
        linkedAccountLast4: draftLast4.replace(/\D/g, '').slice(-4),
        qrAllowedPackages: draftAllowedPackages,
        ownerPin: cleanPin || undefined,
      });
      setDraftOwnerPin('');
      setShowEditModal(false);
      showToast(`QR saved & active: ${cleanVpa}`, 'success');
    } catch (err) {
      if (err instanceof QrPinRequiredError) {
        setPinRequiredMsg(
          err.businessName
            ? `"${cleanVpa}" (${err.businessName}) is locked by an Owner PIN. Enter the PIN below to sync live payments.`
            : err.message
        );
        showToast('Enter Owner PIN to link this QR', 'info');
      } else {
        setShowEditModal(false);
        showToast('Saved QR locally', 'info');
      }
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
    >
      {/* Direct Scan & Edit Row (Owner/Admin only) */}
      {isCashier ? (
        <View style={styles.topActionsRow}>
          <View style={[styles.modePill, { backgroundColor: theme.primaryLight }]}>
            <MaterialCommunityIcons
              name="shield-account-outline"
              size={15}
              color={theme.primaryAccent}
            />
            <Text style={[styles.modePillText, { color: theme.primaryAccent }]}>
              Cashier Mode • Read-Only Shop QR
            </Text>
          </View>
        </View>
      ) : (
        <View style={styles.topActionsRow}>
          <Pressable
            onPress={() => {
              resumeEditAfterScanRef.current = false;
              setShowScanner(true);
            }}
            style={[styles.modePill, { backgroundColor: theme.primaryLight }]}
          >
            <MaterialCommunityIcons
              name="qrcode-scan"
              size={15}
              color={theme.primaryAccent}
            />
            <Text style={[styles.modePillText, { color: theme.primaryAccent }]}>
              Scan New QR
            </Text>
          </Pressable>

          <Pressable
            onPress={() => {
              setDraftName(merchant.businessName || '');
              setDraftVpa(merchant.vpa || '');
              setDraftMc(merchant.merchantCode || '');
              setDraftRawQrUri(merchant.rawQrUri);
              setDraftLast4(merchant.linkedAccountLast4 || '');
              setDraftAllowedPackages(merchant.qrAllowedPackages);
              setDraftOwnerPin('');
              setPinRequiredMsg(null);
              setShowEditModal(true);
            }}
            style={[styles.editPill, { backgroundColor: theme.surface }]}
          >
            <MaterialCommunityIcons
              name="pencil-outline"
              size={14}
              color={theme.textSecondary}
            />
            <Text style={[styles.editPillText, { color: theme.textSecondary }]}>
              Edit / Paste UPI
            </Text>
          </Pressable>
        </View>
      )}

      {!isSignedIn || !qrValue ? (
        <View
          style={[
            styles.standeeCard,
            cardShadowStyle,
            { backgroundColor: theme.surface, padding: 28, alignItems: 'center' },
          ]}
        >
          <MaterialCommunityIcons name="qrcode-plus" size={56} color={theme.primaryAccent} />
          <Text style={[styles.isolationTitle, { color: theme.text, marginTop: 14, fontSize: 17 }]}>
            No Shop QR Added Yet
          </Text>
          <Text style={[styles.isolationSub, { color: theme.textMuted, textAlign: 'center', marginTop: 6 }]}>
            Scan your existing PhonePe, GPay, Paytm, BharatPe or Bank QR sticker or enter your UPI ID manually.
          </Text>
          <Pressable
            onPress={() => {
              resumeEditAfterScanRef.current = false;
              setShowScanner(true);
            }}
            style={[styles.primaryBtn, { backgroundColor: theme.primary, marginTop: 18, paddingHorizontal: 22 }]}
          >
            <MaterialCommunityIcons name="qrcode-scan" size={18} color="#FFF" />
            <Text style={styles.primaryBtnText}>Scan Shop QR</Text>
          </Pressable>
        </View>
      ) : (
        <>
      {/* Printable Universal Counter Standee */}
      <ViewShot ref={standeeRef} options={{ format: 'png', quality: 1 }}>
        <View
          style={[
            styles.standeeCard,
            cardShadowStyle,
            { backgroundColor: theme.surface },
          ]}
        >
          <View
            style={[styles.standeeHeader, { backgroundColor: theme.primary }]}
          >
            <Text style={styles.standeeKicker}>
              UNIVERSAL UPI • ACCEPTED HERE
            </Text>
            <Text style={styles.standeeShop}>
              {merchant.businessName || (merchant.vpa ? merchant.vpa.split('@')[0] : 'Merchant')}
            </Text>
            {parsedAmount > 0 ? (
              <View style={styles.amountBadge}>
                <Text style={styles.amountBadgeText}>
                  Requesting ₹{parsedAmount.toFixed(2)}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.qrFrame}>
            <QRCode
              value={qrValue}
              size={220}
              color="#101820"
              backgroundColor="#FFFFFF"
            />
          </View>

          <Pressable
            onPress={handleCopy}
            accessibilityRole="button"
            accessibilityLabel="Copy UPI ID"
            style={[
              styles.vpaCopyRow,
              { backgroundColor: theme.primaryLight },
            ]}
          >
            <Text
              style={[styles.vpaValue, { color: theme.primaryAccent }]}
              numberOfLines={1}
            >
              {merchant.vpa}
            </Text>
            <MaterialCommunityIcons
              name="content-copy"
              size={15}
              color={theme.primaryAccent}
            />
          </Pressable>

          <Text style={[styles.universalCaption, { color: theme.textMuted }]}>
            Pay with PhonePe, GPay, Paytm, BHIM, Amazon Pay, CRED or any Bank UPI app
          </Text>
        </View>
      </ViewShot>

      {/* Minimal Bottom Action Pills */}
      <View style={styles.actionRow}>
        <Pressable
          onPress={openDeskKioskMode}
          style={[styles.primaryBtn, { backgroundColor: theme.primary }]}
        >
          <MaterialCommunityIcons name="monitor-dashboard" size={18} color="#FFF" />
          <Text style={styles.primaryBtnText}>Desk Mode</Text>
        </Pressable>

        <Pressable
          onPress={handleSharePoster}
          style={[styles.secondaryBtn, { backgroundColor: theme.primaryLight }]}
        >
          <MaterialCommunityIcons
            name="share-variant"
            size={18}
            color={theme.primaryAccent}
          />
          <Text style={[styles.secondaryBtnText, { color: theme.primaryAccent }]}>
            Share Standee
          </Text>
        </Pressable>
      </View>

      <Pressable
        onPress={() => setShowAmountModal(true)}
        style={styles.ghostBtn}
      >
        <MaterialCommunityIcons
          name="currency-inr"
          size={16}
          color={theme.textSecondary}
        />
        <Text style={[styles.ghostBtnText, { color: theme.textSecondary }]}>
          {parsedAmount > 0
            ? `Fixed Amount: ₹${parsedAmount} (Tap to change)`
            : 'Set Fixed Payment Amount'}
        </Text>
      </Pressable>
      </>
      )}

      <View
        style={[
          styles.isolationCard,
          { backgroundColor: theme.surface },
        ]}
      >
        <MaterialCommunityIcons
          name={
            isCashier
              ? 'cloud-sync-outline'
              : settings.onlyAddedQrAlerts
                ? 'shield-check'
                : 'shield-off-outline'
          }
          size={18}
          color={
            isCashier
              ? theme.primaryAccent
              : settings.onlyAddedQrAlerts
                ? theme.success
                : theme.textMuted
          }
        />
        <View style={{ flex: 1 }}>
          {isCashier ? (
            <>
              <Text style={[styles.isolationTitle, { color: theme.text }]}>
                Cashier Live Sync ({merchant.businessName || merchant.vpa})
              </Text>
              <Text style={[styles.isolationSub, { color: theme.textMuted }]}>
                Read-only Shop QR standee. Alerts arrive automatically when the shop admin phone receives payments on {merchant.vpa}.
              </Text>
              <Text style={[styles.isolationSub, { color: theme.primaryAccent, marginTop: 4 }]}>
                Cloud Channel: {socketState === 'connected' ? `Live (${Math.max(1, connectedDevices.length)} device${connectedDevices.length === 1 ? '' : 's'} connected)` : socketState}
              </Text>
            </>
          ) : (
            <>
              <Text style={[styles.isolationTitle, { color: theme.text }]}>
                {settings.onlyAddedQrAlerts
                  ? `Only Added QR Mode Active (${activeProviderLabel})`
                  : 'Listening to All QRs & Apps'}
              </Text>
              <Text style={[styles.isolationSub, { color: theme.textMuted }]}>
                {settings.onlyAddedQrAlerts
                  ? merchant.linkedAccountLast4
                    ? `Blocks other UPI apps and Bank SMS not ending in **${merchant.linkedAccountLast4}`
                    : `Ignores payments received on other UPI apps. Tap Edit / Scan to add Bank A/c last 4 for Bank SMS.`
                  : 'All incoming UPI & Bank SMS alerts will announce'}
              </Text>
              <Text style={[styles.isolationSub, { color: theme.primaryAccent, marginTop: 4 }]}>
                Multi-Device Sync: {socketState === 'connected' ? `Live (${Math.max(1, connectedDevices.length)} device${connectedDevices.length === 1 ? '' : 's'} linked to ${merchant.vpa})` : `Channel ${merchant.merchantId} • ${socketState}`}
                {merchant.pairingCode ? ` • Fixed Code: ${merchant.pairingCode}` : ''}
                {merchant.hasOwnerPin ? ' • PIN Protected' : ''}
              </Text>
            </>
          )}
        </View>
      </View>

      {/* Soundbox Desk / Kiosk Mode Modal (QR + Live Payment Flash) */}
      <Modal
        visible={showFullscreen}
        animationType="fade"
        onRequestClose={() => void closeDeskKioskMode()}
      >
        <View style={styles.fullscreenWrap}>
          <Pressable
            onPress={() => void closeDeskKioskMode()}
            accessibilityRole="button"
            accessibilityLabel="Exit Desk Mode"
            style={styles.fullscreenClose}
          >
            <MaterialCommunityIcons name="close" size={24} color="#101820" />
          </Pressable>

          <View style={styles.kioskStatusPill}>
            <View style={styles.kioskDot} />
            <Text style={styles.kioskStatusText}>
              {settings.isSoundboxActive
                ? 'SOUNDBOX LISTENING'
                : 'SOUNDBOX MUTED'}
            </Text>
          </View>

          <Text style={styles.fullscreenTitle}>{merchant.businessName}</Text>
          <Text style={styles.fullscreenSub}>Scan & pay with any UPI app</Text>

          <View style={styles.fullscreenQr}>
            <QRCode value={qrValue} size={255} color="#101820" backgroundColor="#FFFFFF" />
          </View>
          <Text style={styles.fullscreenVpa}>{merchant.vpa}</Text>

          {latestArrival ? (
            <View style={styles.kioskFlashCard}>
              <MaterialCommunityIcons
                name="check-circle"
                size={24}
                color="#FFFFFF"
              />
              <View style={{ flex: 1 }}>
                <Text style={styles.kioskFlashTitle}>
                  Received {formatINR(latestArrival.amount)}
                </Text>
                <Text style={styles.kioskFlashSub}>
                  via {latestArrival.appName} • {latestArrival.payerName}
                </Text>
              </View>
            </View>
          ) : summary.latestTransaction ? (
            <View style={styles.kioskLastCard}>
              <Text style={styles.kioskLastLabel}>Last Received</Text>
              <Text style={[styles.kioskLastVal, tabularNumsStyle]}>
                {formatINR(summary.latestTransaction.amount)} •{' '}
                {summary.latestTransaction.appName}
              </Text>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Dynamic Amount Modal */}
      <Modal
        visible={showAmountModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAmountModal(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setShowAmountModal(false)}
        >
          <Pressable
            style={[styles.modalCard, { backgroundColor: theme.surface }]}
            onPress={() => {}}
          >
            <Text style={[styles.modalTitle, { color: theme.text }]}>
              Set Request Amount
            </Text>
            <View
              style={[
                styles.amountInputRow,
                { backgroundColor: theme.background },
              ]}
            >
              <Text style={[styles.rupeePrefix, { color: theme.primaryAccent }]}>
                ₹
              </Text>
              <TextInput
                value={fixedAmount}
                onChangeText={setFixedAmount}
                keyboardType="numeric"
                placeholder="0 (Any amount)"
                placeholderTextColor={theme.textMuted}
                style={[styles.amountInput, tabularNumsStyle, { color: theme.text }]}
                autoFocus
              />
            </View>
            <View style={styles.modalBtnRow}>
              <Pressable
                onPress={() => {
                  setFixedAmount('');
                  setShowAmountModal(false);
                }}
                style={[
                  styles.modalCancelBtn,
                  { backgroundColor: theme.surfaceAlt },
                ]}
              >
                <Text
                  style={[styles.modalCancelText, { color: theme.textSecondary }]}
                >
                  Clear
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setShowAmountModal(false)}
                style={[styles.modalSaveBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={styles.modalSaveText}>Apply</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Edit / Scan / Import Existing UPI QR Modal */}
      <Modal
        visible={showEditModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowEditModal(false)}
      >
        <Pressable
          style={styles.sheetBackdrop}
          onPress={() => setShowEditModal(false)}
        >
          <Pressable
            style={[styles.sheet, { backgroundColor: theme.surface, maxHeight: '88%' }]}
            onPress={() => {}}
          >
            <View style={[styles.handle, { backgroundColor: theme.border }]} />
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              <Text style={[styles.sheetTitle, { color: theme.text }]}>
                Merchant UPI Details
              </Text>

              <Pressable
                onPress={() => {
                  resumeEditAfterScanRef.current = true;
                  setShowEditModal(false);
                  setTimeout(() => setShowScanner(true), 120);
                }}
                style={[styles.scanCta, { backgroundColor: theme.primaryLight }]}
              >
                <MaterialCommunityIcons
                  name="qrcode-scan"
                  size={18}
                  color={theme.primaryAccent}
                />
                <Text style={[styles.scanCtaText, { color: theme.primaryAccent }]}>
                  Scan Existing Shop QR Sticker
                </Text>
              </Pressable>

              <Text style={[styles.fieldLabel, { color: theme.textMuted }]}>
                Shop Display Name
              </Text>
              <TextInput
                value={draftName}
                onChangeText={setDraftName}
                placeholder="Your Shop Name"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.textInput,
                  { backgroundColor: theme.background, color: theme.text },
                ]}
              />

              <Text
                style={[
                  styles.fieldLabel,
                  { color: theme.textMuted, marginTop: 12 },
                ]}
              >
                Universal UPI ID (VPA)
              </Text>
              <TextInput
                value={draftVpa}
                onChangeText={(val) => {
                  setDraftVpa(val);
                  setDraftRawQrUri(undefined);
                  setDraftAllowedPackages(undefined);
                }}
                autoCapitalize="none"
                placeholder="merchant@ybl / @okaxis / @paytm"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.textInput,
                  { backgroundColor: theme.background, color: theme.text },
                ]}
              />

              <Text
                style={[
                  styles.fieldLabel,
                  { color: theme.textMuted, marginTop: 12 },
                ]}
              >
                QR Receiving App ({draftInferredProvider.label})
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 4 }}
              >
                <View style={styles.chipRow}>
                  {QR_PROVIDER_APP_GROUPS.map((grp) => {
                    const active =
                      (draftAllowedPackages &&
                        draftAllowedPackages.join(',') === grp.packages.join(',')) ||
                      (!draftAllowedPackages &&
                        draftInferredProvider.packages.join(',') ===
                          grp.packages.join(','));
                    return (
                      <Pressable
                        key={grp.id}
                        onPress={() => setDraftAllowedPackages(grp.packages)}
                        style={[
                          styles.providerChip,
                          {
                            backgroundColor: active
                              ? theme.primary
                              : theme.background,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.providerChipText,
                            { color: active ? '#FFFFFF' : theme.textSecondary },
                          ]}
                        >
                          {grp.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </ScrollView>

              <Text
                style={[
                  styles.fieldLabel,
                  { color: theme.textMuted, marginTop: 12 },
                ]}
              >
                Linked Bank A/c Last 4 Digits (Bank SMS Filter)
              </Text>
              <TextInput
                value={draftLast4}
                onChangeText={(val) =>
                  setDraftLast4(val.replace(/\D/g, '').slice(0, 4))
                }
                keyboardType="number-pad"
                maxLength={4}
                placeholder="Last 4 digits of linked bank account (optional)"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.textInput,
                  { backgroundColor: theme.background, color: theme.text },
                ]}
              />

              {pinRequiredMsg ? (
                <View
                  style={[
                    styles.isolationCard,
                    { backgroundColor: theme.dangerLight || theme.primaryLight },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="lock-alert-outline"
                    size={18}
                    color={theme.danger || theme.primaryAccent}
                  />
                  <Text
                    style={[
                      styles.isolationSub,
                      {
                        flex: 1,
                        marginTop: 0,
                        color: theme.danger || theme.primaryAccent,
                        fontFamily: FontFamily.bold,
                      },
                    ]}
                  >
                    {pinRequiredMsg}
                  </Text>
                </View>
              ) : null}

              <Text
                style={[
                  styles.fieldLabel,
                  { color: theme.textMuted, marginTop: 12 },
                ]}
              >
                {pinRequiredMsg
                  ? 'Enter Owner PIN to Join Shared QR'
                  : 'Owner / Sync PIN (Optional, Protects Shared QR)'}
              </Text>
              <TextInput
                value={draftOwnerPin}
                onChangeText={(val) =>
                  setDraftOwnerPin(val.replace(/\D/g, '').slice(0, 6))
                }
                keyboardType="number-pad"
                secureTextEntry
                maxLength={6}
                placeholder="4-6 digits (leave blank for instant auto-sync)"
                placeholderTextColor={theme.textMuted}
                style={[
                  styles.textInput,
                  { backgroundColor: theme.background, color: theme.text },
                ]}
              />

              <Text
                style={[
                  styles.fieldLabel,
                  { color: theme.textMuted, marginTop: 14 },
                ]}
              >
                Or Paste UPI QR Link
              </Text>
              <View style={styles.importRow}>
                <TextInput
                  value={importUri}
                  onChangeText={setImportUri}
                  autoCapitalize="none"
                  placeholder="Paste upi://pay?pa=..."
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.textInput,
                    {
                      flex: 1,
                      backgroundColor: theme.background,
                      color: theme.text,
                    },
                  ]}
                />
                <Pressable
                  onPress={handleImportUpiUri}
                  style={[
                    styles.importBtn,
                    { backgroundColor: theme.primaryLight },
                  ]}
                >
                  <Text
                    style={[styles.importBtnText, { color: theme.primaryAccent }]}
                  >
                    Import
                  </Text>
                </Pressable>
              </View>

              <Pressable
                onPress={handleSaveProfile}
                style={[
                  styles.primaryBtn,
                  {
                    marginTop: 18,
                    flex: undefined,
                    backgroundColor: theme.primary,
                  },
                ]}
              >
                <Text style={styles.primaryBtnText}>Save QR Details</Text>
              </Pressable>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <QrScannerModal
        visible={showScanner}
        onClose={() => {
          setShowScanner(false);
          if (resumeEditAfterScanRef.current) {
            resumeEditAfterScanRef.current = false;
            setTimeout(() => setShowEditModal(true), 120);
          }
        }}
        onScannedUpi={async (result) => {
          setDraftVpa(result.vpa);
          if (result.businessName) {
            setDraftName(result.businessName);
          } else if (!draftName.trim() || !merchant.businessName) {
            setDraftName(result.vpa.split('@')[0] || 'Merchant');
          }
          setDraftMc(result.merchantCode || '');
          setDraftRawQrUri(result.rawQrUri);
          setDraftAllowedPackages(undefined);

          if (!resumeEditAfterScanRef.current) {
            try {
              await signInWithQr({
                businessName:
                  result.businessName ||
                  merchant.businessName ||
                  result.vpa.split('@')[0] ||
                  'Merchant',
                vpa: result.vpa,
                merchantCode: result.merchantCode || '',
                rawQrUri: result.rawQrUri,
                linkedAccountLast4: merchant.linkedAccountLast4,
              });
              showToast(`Active QR updated: ${result.vpa}`, 'success');
              return;
            } catch (err) {
              if (err instanceof QrPinRequiredError) {
                setPinRequiredMsg(
                  err.businessName
                    ? `"${result.vpa}" (${err.businessName}) is locked by an Owner PIN. Enter the PIN below to sync live payments.`
                    : err.message
                );
                setDraftOwnerPin('');
                setTimeout(() => setShowEditModal(true), 140);
                showToast('Enter Owner PIN to link this QR', 'info');
                return;
              }
            }
          }
          showToast(`Imported ${result.vpa}`, 'success');
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 36,
  },
  topActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  modePill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    gap: 6,
  },
  modePillText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    gap: 5,
  },
  editPillText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  standeeCard: {
    borderRadius: 26,
    overflow: 'hidden',
    alignItems: 'center',
    paddingBottom: 22,
  },
  standeeHeader: {
    width: '100%',
    paddingVertical: 18,
    paddingHorizontal: 18,
    alignItems: 'center',
  },
  standeeKicker: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 10,
    fontFamily: FontFamily.extraBold,
    letterSpacing: 1,
  },
  standeeShop: {
    color: '#FFFFFF',
    fontSize: 20,
    fontFamily: FontFamily.extraBold,
    marginTop: 5,
    textAlign: 'center',
  },
  amountBadge: {
    backgroundColor: 'rgba(255,255,255,0.2)',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 999,
    marginTop: 8,
  },
  amountBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  qrFrame: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 20,
    marginTop: 18,
  },
  vpaCopyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    marginTop: 10,
    maxWidth: '88%',
    gap: 7,
  },
  vpaValue: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  universalCaption: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    marginTop: 14,
    paddingHorizontal: 24,
    lineHeight: 16,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    gap: 7,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 14,
    gap: 7,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginTop: 8,
    gap: 4,
  },
  ghostBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.semiBold,
  },
  fullscreenWrap: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  fullscreenClose: {
    position: 'absolute',
    top: 48,
    right: 22,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EEF2F3',
    alignItems: 'center',
    justifyContent: 'center',
  },
  kioskStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F4EEFC',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 12,
    gap: 6,
  },
  kioskDot: {
    width: 8,
    height: 8,
    borderRadius: 99,
    backgroundColor: '#0E9F6E',
  },
  kioskStatusText: {
    fontSize: 11,
    fontFamily: FontFamily.extraBold,
    color: '#5F259F',
    letterSpacing: 0.7,
  },
  fullscreenTitle: {
    fontSize: 24,
    fontFamily: FontFamily.extraBold,
    color: '#101820',
    textAlign: 'center',
  },
  fullscreenSub: {
    fontSize: 13,
    fontFamily: FontFamily.medium,
    color: '#4B5563',
    marginTop: 4,
    marginBottom: 22,
  },
  fullscreenQr: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  fullscreenVpa: {
    fontSize: 16,
    fontFamily: FontFamily.bold,
    color: '#5F259F',
    marginTop: 18,
  },
  kioskFlashCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#059669',
    borderRadius: 16,
    paddingHorizontal: 18,
    paddingVertical: 14,
    marginTop: 22,
    width: '100%',
    gap: 12,
  },
  kioskFlashTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
  },
  kioskFlashSub: {
    color: 'rgba(255,255,255,0.9)',
    fontSize: 12,
    fontFamily: FontFamily.medium,
  },
  kioskLastCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#F6F8F8',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginTop: 22,
    width: '100%',
  },
  kioskLastLabel: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
    color: '#818D99',
  },
  kioskLastVal: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#101820',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    borderRadius: 22,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontFamily: FontFamily.extraBold,
    marginBottom: 12,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  rupeePrefix: {
    fontSize: 22,
    fontFamily: FontFamily.extraBold,
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    fontSize: 22,
    fontFamily: FontFamily.bold,
  },
  modalBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelText: {
    fontFamily: FontFamily.bold,
  },
  modalSaveBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSaveText: {
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 99,
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetTitle: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
    marginBottom: 12,
  },
  scanCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 12,
    marginBottom: 14,
    gap: 8,
  },
  scanCtaText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  fieldLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  textInput: {
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    fontFamily: FontFamily.medium,
  },
  importRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  importBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  importBtnText: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  isolationCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
  },
  isolationTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  isolationSub: {
    fontSize: 11,
    fontFamily: FontFamily.regular,
    lineHeight: 16,
    marginTop: 2,
  },
  chipRow: {
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 4,
  },
  providerChip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
  },
  providerChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
});
