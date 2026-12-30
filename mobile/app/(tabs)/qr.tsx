import React, { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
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
import * as Brightness from 'expo-brightness';
import * as Haptics from 'expo-haptics';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FontFamily,
  cardShadowStyle,
  formatINR,
  tabularNumsStyle,
} from '@/src/constants/theme';
import { useSoundbox } from '@/src/context/SoundboxContext';
import {
  buildUpiQrUri,
  resolveSenderDisplayName,
} from '@/src/utils/upiParser';
import { QrPinRequiredError } from '@/src/services/soundboxApi';
import { QrScannerModal } from '@/src/components/QrScannerModal';

export default function QrStandeeScreen() {
  const {
    isSignedIn,
    isCashierTotalsHidden,
    theme,
    merchant,
    settings,
    summary,
    latestArrival,
    savedQrs,
    addSavedQr,
    updateSavedQrNote,
    removeSavedQr,
    signInWithQr,
    showToast,
  } = useSoundbox();
  const isCashier = settings.deviceRole === 'cashier';
  const insets = useSafeAreaInsets();
  const standeeRef = useRef<React.ComponentRef<typeof ViewShot> | null>(null);
  const prevBrightnessRef = useRef<number | null>(null);

  const [previewQrId, setPreviewQrId] = useState<string | null>(null);
  const [fixedAmount, setFixedAmount] = useState('');
  const [showAmountModal, setShowAmountModal] = useState(false);
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [draftBranchNote, setDraftBranchNote] = useState('');
  const [savingBranchNote, setSavingBranchNote] = useState(false);
  const [isBranchInputFocused, setIsBranchInputFocused] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [showFullscreen, setShowFullscreen] = useState(false);

  // PIN unlock state shown only if scanned QR is protected by an Owner PIN
  const [pendingQrPayload, setPendingQrPayload] = useState<{
    businessName: string;
    vpa: string;
    merchantCode?: string;
    rawQrUri?: string;
  } | null>(null);
  const [draftOwnerPin, setDraftOwnerPin] = useState('');
  const [pinRequiredMsg, setPinRequiredMsg] = useState<string | null>(null);

  const parsedAmount = Number(fixedAmount);

  const primaryVpaLower = (merchant.vpa || '').trim().toLowerCase();

  const orderedSavedQrs = useMemo(() => {
    if (savedQrs.length <= 1 || !primaryVpaLower) return savedQrs;
    const main = savedQrs.find(
      (q) => q.vpa.trim().toLowerCase() === primaryVpaLower
    );
    if (!main) return savedQrs;
    return [main, ...savedQrs.filter((q) => q.id !== main.id)];
  }, [savedQrs, primaryVpaLower]);

  const displayedQr = useMemo(() => {
    const matched = previewQrId
      ? orderedSavedQrs.find((q) => q.id === previewQrId)
      : null;
    if (matched) {
      return {
        id: matched.id,
        merchantId: matched.merchantId || merchant.merchantId,
        vpa: matched.vpa,
        businessName: matched.businessName,
        merchantCode: matched.merchantCode,
        rawQrUri: matched.rawQrUri,
        branchNote: matched.branchNote || '',
      };
    }
    const primarySaved = orderedSavedQrs.find(
      (q) => q.vpa.trim().toLowerCase() === primaryVpaLower
    );
    return {
      id: primarySaved?.id || 'active',
      merchantId: merchant.merchantId,
      vpa: merchant.vpa,
      businessName: merchant.businessName,
      merchantCode: merchant.merchantCode,
      rawQrUri: merchant.rawQrUri,
      branchNote: merchant.branchNote || '',
    };
  }, [previewQrId, orderedSavedQrs, merchant, primaryVpaLower]);

  const isPreviewingBranch = Boolean(
    displayedQr.vpa &&
      primaryVpaLower &&
      displayedQr.vpa.trim().toLowerCase() !== primaryVpaLower
  );

  const swipeStateRef = useRef({
    savedQrs: orderedSavedQrs,
    displayedVpa: displayedQr.vpa,
    primaryVpaLower,
  });
  swipeStateRef.current = {
    savedQrs: orderedSavedQrs,
    displayedVpa: displayedQr.vpa,
    primaryVpaLower,
  };

  const qrSwipeResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        !isCashier &&
        swipeStateRef.current.savedQrs.length > 1 &&
        Math.abs(gesture.dx) > 18 &&
        Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4,
      onPanResponderRelease: (_evt, gesture) => {
        const {
          savedQrs: list,
          displayedVpa,
          primaryVpaLower: mainVpa,
        } = swipeStateRef.current;
        if (list.length <= 1 || Math.abs(gesture.dx) < 45) return;
        const currentIdx = list.findIndex(
          (q) => q.vpa.trim().toLowerCase() === (displayedVpa || '').trim().toLowerCase()
        );
        const baseIdx = currentIdx >= 0 ? currentIdx : 0;
        const step = gesture.dx < 0 ? 1 : -1;
        const nextIdx = (baseIdx + step + list.length) % list.length;
        const nextQr = list[nextIdx];
        if (!nextQr) return;
        void Haptics.selectionAsync().catch(() => { });
        const nextIsMain = nextQr.vpa.trim().toLowerCase() === mainVpa;
        setPreviewQrId(nextIsMain ? null : nextQr.id);
      },
    })
  ).current;

  const qrValue = useMemo(() => {
    if (!displayedQr.vpa || !displayedQr.vpa.includes('@')) return '';
    return buildUpiQrUri({
      vpa: displayedQr.vpa,
      businessName: displayedQr.businessName,
      merchantCode: displayedQr.merchantCode,
      rawQrUri: displayedQr.rawQrUri,
      note: displayedQr.branchNote || undefined,
      amount:
        Number.isFinite(parsedAmount) && parsedAmount > 0
          ? parsedAmount
          : undefined,
    });
  }, [displayedQr, parsedAmount]);

  const handleOpenBranchModal = () => {
    if (isCashier) return;
    void Haptics.selectionAsync().catch(() => { });
    setDraftBranchNote(displayedQr.branchNote || '');
    setIsBranchInputFocused(false);
    setShowBranchModal(true);
  };

  const handleSaveBranchNote = async (explicitValue?: string) => {
    if (savingBranchNote || isCashier) return;
    const raw = explicitValue !== undefined ? explicitValue : draftBranchNote;
    const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 60);
    setSavingBranchNote(true);
    try {
      await updateSavedQrNote(displayedQr.id, cleaned);
      setShowBranchModal(false);
      showToast(
        cleaned ? `Branch note saved: ${cleaned}` : 'Branch note cleared',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Could not save branch note', 'error');
    } finally {
      setSavingBranchNote(false);
    }
  };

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

  const handleSharePoster = async () => {
    if (Platform.OS === 'web' || !standeeRef.current) {
      await Share.share({
        message: qrValue || 'Scan & Pay via UPI',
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
          dialogTitle: 'Universal UPI QR',
        });
      } else {
        await Share.share({ message: qrValue || 'Scan & Pay via UPI' });
      }
    } catch {
      await Share.share({ message: qrValue || 'Scan & Pay via UPI' });
    }
  };

  const handleUnlockPinQr = async () => {
    if (!pendingQrPayload) return;
    const cleanPin = draftOwnerPin.trim();
    if (cleanPin.length < 4) {
      showToast('Owner PIN must be at least 4 digits', 'error');
      return;
    }
    try {
      if (isSignedIn && !isCashier) {
        await addSavedQr({
          businessName: pendingQrPayload.businessName,
          vpa: pendingQrPayload.vpa,
          merchantCode: pendingQrPayload.merchantCode || '',
          rawQrUri: pendingQrPayload.rawQrUri,
          ownerPin: cleanPin,
        });
        showToast(`Added branch QR: ${pendingQrPayload.vpa}`, 'success');
      } else {
        await signInWithQr({
          businessName: pendingQrPayload.businessName,
          vpa: pendingQrPayload.vpa,
          merchantCode: pendingQrPayload.merchantCode || '',
          rawQrUri: pendingQrPayload.rawQrUri,
          ownerPin: cleanPin,
        });
        showToast('Shop QR updated', 'success');
      }
      setPendingQrPayload(null);
      setPinRequiredMsg(null);
      setDraftOwnerPin('');
    } catch (err) {
      if (err instanceof QrPinRequiredError) {
        setPinRequiredMsg(err.message);
        showToast('Incorrect Owner PIN', 'error');
      } else {
        setPendingQrPayload(null);
        setPinRequiredMsg(null);
        showToast('Could not verify PIN', 'error');
      }
    }
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {/* Top Status & Action Strip */}
      <View style={styles.topActionsRow}>
        <View
          style={[
            styles.statusPill,
            {
              backgroundColor: settings.isSoundboxActive
                ? 'rgba(14, 159, 110, 0.12)'
                : theme.surfaceAlt,
            },
          ]}
        >
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: settings.isSoundboxActive
                  ? theme.success
                  : theme.textMuted,
              },
            ]}
          />
          <Text
            style={[
              styles.statusPillText,
              {
                color: settings.isSoundboxActive
                  ? theme.success
                  : theme.textSecondary,
              },
            ]}
          >
            {isCashier
              ? 'Read-Only QR'
              : settings.isSoundboxActive
                ? 'Soundbox Active'
                : 'Soundbox Muted'}
          </Text>
        </View>
      </View>

      {!isSignedIn || !qrValue ? (
        <View
          style={[
            styles.standeeCard,
            cardShadowStyle,
            { backgroundColor: theme.surface, padding: 28, alignItems: 'center' },
          ]}
        >
          <MaterialCommunityIcons name="qrcode-plus" size={56} color={theme.primaryAccent} />
          <Text style={[styles.emptyTitle, { color: theme.text }]}>
            No Shop QR Added Yet
          </Text>
          <Text style={[styles.emptySub, { color: theme.textMuted }]}>
            Scan your existing PhonePe, GPay, Paytm, BharatPe or Bank QR sticker.
          </Text>
          <Pressable
            onPress={() => setShowScanner(true)}
            style={[
              styles.primaryBtn,
              { backgroundColor: theme.primary, marginTop: 18, paddingHorizontal: 22, flex: undefined },
            ]}
          >
            <MaterialCommunityIcons name="qrcode-scan" size={18} color="#FFF" />
            <Text style={styles.primaryBtnText}>Scan Shop QR</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* Multi-QR Branch Selector (Admin stays on Main Shop; tapping previews branch QR cleanly) */}
          {!isCashier && orderedSavedQrs.length > 0 ? (
            <View style={styles.multiQrWrap}>
              <View style={styles.multiQrHeader}>
                <Text style={[styles.multiQrTitle, { color: theme.textSecondary }]}>
                  Branch &amp; Shop QRs ({orderedSavedQrs.length})
                </Text>
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => { });
                    setShowScanner(true);
                  }}
                  style={[styles.addQrMiniBtn, { backgroundColor: theme.primaryLight }]}
                >
                  <MaterialCommunityIcons
                    name="plus"
                    size={14}
                    color={theme.primaryAccent}
                  />
                  <Text style={[styles.addQrMiniText, { color: theme.primaryAccent }]}>
                    Add Branch QR
                  </Text>
                </Pressable>
              </View>

              <ScrollView
                horizontal
                keyboardShouldPersistTaps="handled"
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.savedQrRow}
              >
                {orderedSavedQrs.map((item) => {
                  const isMainAdmin =
                    item.vpa.trim().toLowerCase() === primaryVpaLower;
                  const isSelected =
                    item.vpa.trim().toLowerCase() ===
                    (displayedQr.vpa || '').trim().toLowerCase();
                  return (
                    <View
                      key={item.id}
                      style={[
                        styles.savedQrChip,
                        {
                          backgroundColor: isSelected ? theme.primary : theme.surface,
                          borderColor: isSelected ? theme.primary : theme.hairline,
                        },
                      ]}
                    >
                      <Pressable
                        onPress={() => {
                          if (isSelected) return;
                          void Haptics.selectionAsync().catch(() => { });
                          setPreviewQrId(isMainAdmin ? null : item.id);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}
                      >
                        <MaterialCommunityIcons
                          name={isMainAdmin ? 'shield-crown-outline' : 'qrcode'}
                          size={14}
                          color={isSelected ? '#FFFFFF' : theme.primaryAccent}
                        />
                        <Text
                          style={[
                            styles.savedQrChipText,
                            { color: isSelected ? '#FFFFFF' : theme.text },
                          ]}
                          numberOfLines={1}
                        >
                          {isMainAdmin
                            ? item.branchNote
                              ? `${item.branchNote} · Main`
                              : `Main · ${item.vpa}`
                            : item.branchNote
                              ? `${item.branchNote} · ${item.vpa}`
                              : item.vpa}
                        </Text>
                      </Pressable>
                      {!isCashier && !isMainAdmin ? (
                        <Pressable
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => { });
                            Alert.alert(
                              'Remove Branch QR?',
                              `Remove ${item.branchNote ? `${item.branchNote} (${item.vpa})` : item.vpa} from this Admin phone?`,
                              [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Remove',
                                  style: 'destructive',
                                  onPress: () => {
                                    if (previewQrId === item.id) {
                                      setPreviewQrId(null);
                                    }
                                    void removeSavedQr(item.id);
                                  },
                                },
                              ]
                            );
                          }}
                          hitSlop={8}
                          accessibilityRole="button"
                          accessibilityLabel={`Remove ${item.vpa}`}
                        >
                          <MaterialCommunityIcons
                            name="close-circle"
                            size={14}
                            color={isSelected ? 'rgba(255,255,255,0.82)' : theme.textMuted}
                          />
                        </Pressable>
                      ) : null}
                    </View>
                  );
                })}
              </ScrollView>

              {isPreviewingBranch ? (
                <View
                  style={[
                    styles.branchPreviewStrip,
                    {
                      backgroundColor: theme.surface,
                      borderColor: theme.hairline,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="storefront-outline"
                    size={14}
                    color={theme.primaryAccent}
                  />
                  <Text
                    style={[styles.branchPreviewText, { color: theme.textSecondary }]}
                    numberOfLines={1}
                  >
                    Branch preview • Admin stays on Main Shop
                  </Text>
                  <Pressable
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => { });
                      setPreviewQrId(null);
                    }}
                    hitSlop={6}
                    style={[
                      styles.branchPreviewBackPill,
                      { backgroundColor: theme.primaryLight },
                    ]}
                  >
                    <Text
                      style={[
                        styles.branchPreviewBackText,
                        { color: theme.primaryAccent },
                      ]}
                    >
                      Main QR
                    </Text>
                  </Pressable>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Pure Universal UPI QR Card (QR only — no personal/user details shown) */}
          <ViewShot ref={standeeRef} options={{ format: 'png', quality: 1 }}>
            <View
              {...qrSwipeResponder.panHandlers}
              style={[
                styles.standeeCard,
                cardShadowStyle,
                {
                  backgroundColor: theme.surface,
                  borderColor: theme.hairline,
                  borderWidth: StyleSheet.hairlineWidth,
                },
              ]}
            >
              <View
                style={[styles.standeeHeader, { backgroundColor: theme.primary, paddingVertical: 16 }]}
              >
                <Text style={styles.standeeShop}>Scan &amp; Pay</Text>
                <Text style={[styles.standeeKicker, { marginTop: 4, opacity: 0.85 }]}>
                  {displayedQr.vpa}
                </Text>
                {displayedQr.branchNote ? (
                  <Pressable
                    onPress={handleOpenBranchModal}
                    disabled={isCashier}
                    style={styles.branchStandeeBadge}
                  >
                    <MaterialCommunityIcons
                      name="storefront-outline"
                      size={12}
                      color="#FFFFFF"
                    />
                    <Text style={styles.branchStandeeBadgeText} numberOfLines={1}>
                      {displayedQr.branchNote}
                    </Text>
                  </Pressable>
                ) : null}
                {parsedAmount > 0 ? (
                  <View style={styles.amountBadge}>
                    <Text style={[styles.amountBadgeText, tabularNumsStyle]}>
                      Requesting {formatINR(parsedAmount)}
                    </Text>
                  </View>
                ) : null}
              </View>

              <View style={[styles.qrFrame, { paddingVertical: 28 }]}>
                <QRCode
                  value={qrValue}
                  size={236}
                  color="#101820"
                  backgroundColor="#FFFFFF"
                />
                {orderedSavedQrs.length > 1 ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 }}>
                    {orderedSavedQrs.map((item) => {
                      const activeDot =
                        item.vpa.trim().toLowerCase() ===
                        (displayedQr.vpa || '').trim().toLowerCase();
                      return (
                        <View
                          key={item.id}
                          style={{
                            width: activeDot ? 16 : 6,
                            height: 6,
                            borderRadius: 999,
                            backgroundColor: activeDot ? theme.primary : theme.hairline,
                          }}
                        />
                      );
                    })}
                  </View>
                ) : null}
              </View>
            </View>
          </ViewShot>

          {/* Primary Action Buttons */}
          <View style={styles.actionRow}>
            <Pressable
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => { });
                void openDeskKioskMode();
              }}
              style={({ pressed }) => [
                styles.primaryBtn,
                { backgroundColor: theme.primary },
                pressed && { opacity: 0.9 },
              ]}
            >
              <MaterialCommunityIcons name="storefront-outline" size={18} color="#FFF" />
              <Text style={styles.primaryBtnText}>Counter Mode</Text>
            </Pressable>

            <Pressable
              onPress={() => {
                void Haptics.selectionAsync().catch(() => { });
                void handleSharePoster();
              }}
              style={({ pressed }) => [
                styles.secondaryBtn,
                { backgroundColor: theme.primaryLight },
                pressed && { opacity: 0.85 },
              ]}
            >
              <MaterialCommunityIcons
                name="share-variant"
                size={18}
                color={theme.primaryAccent}
              />
              <Text style={[styles.secondaryBtnText, { color: theme.primaryAccent }]}>
                Share QR
              </Text>
            </Pressable>
          </View>

          {/* Branch / Counter Note Card (Owner) */}
          {!isCashier ? (
            <Pressable
              onPress={handleOpenBranchModal}
              accessibilityRole="button"
              accessibilityLabel="Branch or Counter Note"
              style={({ pressed }) => [
                styles.branchCard,
                {
                  backgroundColor: pressed ? theme.surfaceAlt : theme.surface,
                  borderColor: theme.hairline,
                },
              ]}
            >
              <View
                style={[
                  styles.branchIconBox,
                  {
                    backgroundColor: displayedQr.branchNote
                      ? theme.primaryLight
                      : theme.surfaceAlt,
                    borderColor: displayedQr.branchNote
                      ? theme.primaryMuted
                      : theme.hairline,
                  },
                ]}
              >
                <MaterialCommunityIcons
                  name="tag-outline"
                  size={18}
                  color={
                    displayedQr.branchNote
                      ? theme.primaryAccent
                      : theme.textSecondary
                  }
                />
              </View>

              <View style={styles.branchCopyCol}>
                {displayedQr.branchNote ? (
                  <>
                    <Text
                      style={[styles.branchEyebrow, { color: theme.textMuted }]}
                    >
                      Branch / Counter Note{isPreviewingBranch ? ` • ${displayedQr.vpa}` : ''}
                    </Text>
                    <Text
                      style={[styles.branchValue, { color: theme.text }]}
                      numberOfLines={1}
                    >
                      {displayedQr.branchNote}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text
                      style={[styles.branchTitle, { color: theme.text }]}
                    >
                      Branch / Counter Note
                    </Text>
                    <Text
                      style={[styles.branchSub, { color: theme.textMuted }]}
                      numberOfLines={1}
                    >
                      {isPreviewingBranch
                        ? `Label ${displayedQr.vpa} to track counter payments`
                        : 'Assign a label to track counter payments'}
                    </Text>
                  </>
                )}
              </View>

              {displayedQr.branchNote ? (
                <View style={styles.branchEditAccessory}>
                  <Text
                    style={[
                      styles.branchEditText,
                      { color: theme.primaryAccent },
                    ]}
                  >
                    Edit
                  </Text>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={16}
                    color={theme.textMuted}
                  />
                </View>
              ) : (
                <View
                  style={[
                    styles.branchAddPill,
                    { backgroundColor: theme.primaryLight },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="plus"
                    size={13}
                    color={theme.primaryAccent}
                  />
                  <Text
                    style={[
                      styles.branchAddPillText,
                      { color: theme.primaryAccent },
                    ]}
                  >
                    Add
                  </Text>
                </View>
              )}
            </Pressable>
          ) : null}

          {/* Quick Fixed-Amount Request Card */}
          <View
            style={[
              styles.amountCard,
              {
                backgroundColor: theme.surface,
                borderColor: theme.hairline,
              },
            ]}
          >
            <View style={styles.amountCardTop}>
              <Text style={[styles.amountCardTitle, { color: theme.text }]}>
                {parsedAmount > 0
                  ? `Fixed Request: ${formatINR(parsedAmount)}`
                  : 'Request Specific Amount'}
              </Text>
              {parsedAmount > 0 ? (
                <Pressable
                  onPress={() => {
                    void Haptics.selectionAsync().catch(() => { });
                    setFixedAmount('');
                  }}
                  style={[styles.clearChip, { backgroundColor: theme.dangerLight }]}
                >
                  <Text style={[styles.clearChipText, { color: theme.danger }]}>
                    Clear
                  </Text>
                </Pressable>
              ) : null}
            </View>

            <View style={styles.presetRow}>
              {[50, 100, 200, 500].map((amt) => {
                const active = parsedAmount === amt;
                return (
                  <Pressable
                    key={amt}
                    onPress={() => {
                      void Haptics.selectionAsync().catch(() => { });
                      setFixedAmount(active ? '' : String(amt));
                    }}
                    style={[
                      styles.presetChip,
                      {
                        backgroundColor: active ? theme.primary : theme.surfaceAlt,
                        borderColor: active ? theme.primary : theme.hairline,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.presetChipText,
                        tabularNumsStyle,
                        { color: active ? '#FFFFFF' : theme.textSecondary },
                      ]}
                    >
                      ₹{amt}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => { });
                  setShowAmountModal(true);
                }}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: theme.primaryLight,
                    borderColor: theme.primaryLight,
                  },
                ]}
              >
                <Text style={[styles.presetChipText, { color: theme.primaryAccent }]}>
                  Custom
                </Text>
              </Pressable>
            </View>
          </View>
        </>
      )}

      {/* Soundbox Desk / Kiosk Mode Modal (Pure QR + Live Payment Flash) */}
      <Modal
        visible={showFullscreen}
        animationType="fade"
        onRequestClose={() => void closeDeskKioskMode()}
      >
        <View style={styles.fullscreenWrap}>
          <Pressable
            onPress={() => void closeDeskKioskMode()}
            accessibilityRole="button"
            accessibilityLabel="Exit Counter Mode"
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

          <Text style={styles.fullscreenSub}>Scan &amp; pay with any UPI app</Text>
          {displayedQr.branchNote ? (
            <View style={styles.kioskBranchPill}>
              <MaterialCommunityIcons
                name="tag-outline"
                size={13}
                color="#5F259F"
              />
              <Text style={styles.kioskBranchText}>{displayedQr.branchNote}</Text>
            </View>
          ) : null}
          {parsedAmount > 0 ? (
            <View style={styles.kioskAmountPill}>
              <Text style={styles.kioskAmountText}>
                Requesting ₹{parsedAmount.toFixed(2)}
              </Text>
            </View>
          ) : null}

          <View style={styles.fullscreenQr}>
            <QRCode value={qrValue} size={260} color="#101820" backgroundColor="#FFFFFF" />
          </View>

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
                  via {latestArrival.appName} • {resolveSenderDisplayName(latestArrival)}
                </Text>
              </View>
            </View>
          ) : summary.latestTransaction ? (
            <View style={styles.kioskLastCard}>
              <Text style={styles.kioskLastLabel}>Last Received</Text>
              <Text style={[styles.kioskLastVal, tabularNumsStyle]}>
                {formatINR(summary.latestTransaction.amount)} •{' '}
                {resolveSenderDisplayName(summary.latestTransaction)}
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
        <KeyboardAvoidingView behavior="padding" style={styles.modalFlex}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => setShowAmountModal(false)}
          >
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <Pressable
                style={[styles.modalCard, { backgroundColor: theme.surface }]}
                onPress={() => { }}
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
            </ScrollView>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      {/* Branch / Counter Note Bottom Sheet */}
      <Modal
        visible={showBranchModal}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!savingBranchNote) setShowBranchModal(false);
        }}
      >
        <View style={styles.branchSheetBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!savingBranchNote) setShowBranchModal(false);
            }}
          />
          <KeyboardAvoidingView
            behavior="padding"
            style={styles.branchSheetKav}
          >
            <View
              style={[
                styles.branchSheet,
                {
                  backgroundColor: theme.surface,
                  paddingBottom: Math.max(insets.bottom + 14, 24),
                },
              ]}
            >
              <View style={styles.branchHandleRow}>
                <View
                  style={[
                    styles.branchHandle,
                    { backgroundColor: theme.border },
                  ]}
                />
              </View>

              <View style={styles.branchSheetHeader}>
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text
                    style={[styles.branchSheetTitle, { color: theme.text }]}
                  >
                    Branch / Counter Note
                  </Text>
                  <View style={styles.branchVpaRow}>
                    <MaterialCommunityIcons
                      name="qrcode"
                      size={12.5}
                      color={theme.textMuted}
                    />
                    <Text
                      style={[styles.branchVpaText, { color: theme.textMuted }]}
                      numberOfLines={1}
                    >
                      {merchant.vpa}
                    </Text>
                  </View>
                </View>

                <Pressable
                  onPress={() => {
                    if (!savingBranchNote) setShowBranchModal(false);
                  }}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel="Close branch note sheet"
                  style={({ pressed }) => [
                    styles.branchCloseBtn,
                    {
                      backgroundColor: theme.surfaceAlt,
                      opacity: pressed ? 0.7 : 1,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="close"
                    size={18}
                    color={theme.textSecondary}
                  />
                </Pressable>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                showsVerticalScrollIndicator={false}
                bounces={false}
                contentContainerStyle={styles.branchSheetBody}
              >
                <View style={styles.branchFieldHeader}>
                  <Text
                    style={[
                      styles.branchSectionLabel,
                      { color: theme.textMuted },
                    ]}
                  >
                    {isPreviewingBranch ? `LABEL NAME • ${displayedQr.vpa}` : 'LABEL NAME'}
                  </Text>
                  <Text
                    style={[
                      styles.branchCharCount,
                      tabularNumsStyle,
                      { color: theme.textMuted },
                    ]}
                  >
                    {draftBranchNote.trim().length}/60
                  </Text>
                </View>

                <View
                  style={[
                    styles.branchInputShell,
                    {
                      backgroundColor: theme.background,
                      borderColor: isBranchInputFocused
                        ? theme.primaryAccent
                        : theme.border,
                    },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="tag-outline"
                    size={17}
                    color={
                      isBranchInputFocused
                        ? theme.primaryAccent
                        : theme.textMuted
                    }
                  />
                  <TextInput
                    value={draftBranchNote}
                    onChangeText={setDraftBranchNote}
                    onFocus={() => setIsBranchInputFocused(true)}
                    onBlur={() => setIsBranchInputFocused(false)}
                    placeholder="e.g. Main Branch, Counter 2"
                    placeholderTextColor={theme.textMuted}
                    maxLength={60}
                    returnKeyType="done"
                    onSubmitEditing={() => void handleSaveBranchNote()}
                    style={[styles.branchInputText, { color: theme.text }]}
                  />
                  {draftBranchNote.length > 0 ? (
                    <Pressable
                      onPress={() => {
                        void Haptics.selectionAsync().catch(() => { });
                        setDraftBranchNote('');
                      }}
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel="Clear branch note input"
                    >
                      <MaterialCommunityIcons
                        name="close-circle"
                        size={17}
                        color={theme.textMuted}
                      />
                    </Pressable>
                  ) : null}
                </View>

                <Text
                  style={[
                    styles.branchSectionLabel,
                    {
                      color: theme.textMuted,
                      marginTop: 18,
                      marginBottom: 8,
                    },
                  ]}
                >
                  QUICK PRESETS
                </Text>

                <View style={styles.branchPresetsGrid}>
                  {['Main Branch', 'Counter 1', 'Counter 2', 'Cash Desk'].map(
                    (preset) => {
                      const selected = draftBranchNote.trim() === preset;
                      return (
                        <Pressable
                          key={preset}
                          onPress={() => {
                            void Haptics.selectionAsync().catch(() => { });
                            setDraftBranchNote(preset);
                          }}
                          style={({ pressed }) => [
                            styles.branchPresetTile,
                            {
                              backgroundColor: selected
                                ? theme.primaryLight
                                : theme.surface,
                              borderColor: selected
                                ? theme.primaryAccent
                                : theme.border,
                              opacity: pressed ? 0.85 : 1,
                            },
                          ]}
                        >
                          <Text
                            style={[
                              styles.branchPresetText,
                              {
                                color: selected
                                  ? theme.primaryAccent
                                  : theme.textSecondary,
                                fontFamily: selected
                                  ? FontFamily.semiBold
                                  : FontFamily.medium,
                              },
                            ]}
                            numberOfLines={1}
                          >
                            {preset}
                          </Text>
                          {selected ? (
                            <MaterialCommunityIcons
                              name="check"
                              size={15}
                              color={theme.primaryAccent}
                            />
                          ) : null}
                        </Pressable>
                      );
                    }
                  )}
                </View>

                <View
                  style={[
                    styles.branchInfoStrip,
                    { backgroundColor: theme.surfaceAlt },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="information-outline"
                    size={14}
                    color={theme.textMuted}
                    style={{ marginTop: 1 }}
                  />
                  <Text
                    style={[
                      styles.branchInfoText,
                      { color: theme.textSecondary },
                    ]}
                  >
                    Shown on Receipts, History search, and CSV exports. Encoded in unsigned QRs automatically.
                  </Text>
                </View>

                <View style={styles.branchFooterRow}>
                  <Pressable
                    onPress={() => void handleSaveBranchNote('')}
                    disabled={
                      savingBranchNote ||
                      (!displayedQr.branchNote && !draftBranchNote.trim())
                    }
                    style={({ pressed }) => [
                      styles.branchClearBtn,
                      {
                        backgroundColor: theme.surfaceAlt,
                        borderColor: theme.border,
                        opacity:
                          savingBranchNote ||
                          (!displayedQr.branchNote && !draftBranchNote.trim())
                            ? 0.45
                            : pressed
                              ? 0.8
                              : 1,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.branchClearText,
                        { color: theme.textSecondary },
                      ]}
                    >
                      Clear
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() => void handleSaveBranchNote()}
                    disabled={savingBranchNote}
                    style={({ pressed }) => [
                      styles.branchSaveBtn,
                      {
                        backgroundColor: theme.primary,
                        opacity: savingBranchNote ? 0.75 : pressed ? 0.9 : 1,
                      },
                    ]}
                  >
                    {savingBranchNote ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : null}
                    <Text style={styles.branchSaveText}>
                      {savingBranchNote ? 'Saving...' : 'Save Note'}
                    </Text>
                  </Pressable>
                </View>
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      {/* Owner PIN Prompt Modal (shown only if a newly scanned QR requires PIN) */}
      <Modal
        visible={Boolean(pendingQrPayload && pinRequiredMsg)}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setPendingQrPayload(null);
          setPinRequiredMsg(null);
        }}
      >
        <KeyboardAvoidingView behavior="padding" style={styles.modalFlex}>
          <Pressable
            style={styles.modalBackdrop}
            onPress={() => {
              setPendingQrPayload(null);
              setPinRequiredMsg(null);
            }}
          >
            <ScrollView
              contentContainerStyle={styles.modalScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
              bounces={false}
            >
              <Pressable
                style={[styles.modalCard, { backgroundColor: theme.surface }]}
                onPress={() => { }}
              >
                <Text style={[styles.modalTitle, { color: theme.text }]}>
                  Enter Owner PIN
                </Text>
                <Text style={[styles.emptySub, { color: theme.textSecondary, textAlign: 'left', marginTop: 0, marginBottom: 12 }]}>
                  {pinRequiredMsg}
                </Text>
                <TextInput
                  value={draftOwnerPin}
                  onChangeText={(val) =>
                    setDraftOwnerPin(val.replace(/\D/g, '').slice(0, 6))
                  }
                  keyboardType="number-pad"
                  secureTextEntry
                  maxLength={6}
                  placeholder="4-6 digit Owner PIN"
                  placeholderTextColor={theme.textMuted}
                  style={[
                    styles.textInput,
                    { backgroundColor: theme.background, color: theme.text },
                  ]}
                />
                <View style={styles.modalBtnRow}>
                  <Pressable
                    onPress={() => {
                      setPendingQrPayload(null);
                      setPinRequiredMsg(null);
                    }}
                    style={[
                      styles.modalCancelBtn,
                      { backgroundColor: theme.surfaceAlt },
                    ]}
                  >
                    <Text
                      style={[styles.modalCancelText, { color: theme.textSecondary }]}
                    >
                      Cancel
                    </Text>
                  </Pressable>
                  <Pressable
                    onPress={() => void handleUnlockPinQr()}
                    style={[styles.modalSaveBtn, { backgroundColor: theme.primary }]}
                  >
                    <Text style={styles.modalSaveText}>Unlock QR</Text>
                  </Pressable>
                </View>
              </Pressable>
            </ScrollView>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>

      <QrScannerModal
        visible={showScanner}
        onClose={() => setShowScanner(false)}
        onScannedUpi={async (result) => {
          const payload = {
            businessName:
              result.businessName ||
              merchant.businessName ||
              result.vpa.split('@')[0] ||
              'Merchant',
            vpa: result.vpa,
            merchantCode: result.merchantCode || '',
            rawQrUri: result.rawQrUri,
          };
          try {
            if (isSignedIn && !isCashier) {
              await addSavedQr(payload);
              showToast(`Added branch QR: ${payload.vpa}`, 'success');
            } else {
              await signInWithQr(payload);
              showToast('Shop QR updated', 'success');
            }
          } catch (err) {
            if (err instanceof QrPinRequiredError) {
              setPendingQrPayload(payload);
              setPinRequiredMsg(err.message);
              setDraftOwnerPin('');
              showToast('Enter Owner PIN to link this QR', 'info');
            } else {
              showToast(
                isSignedIn && !isCashier ? 'Could not add branch QR' : 'Could not update QR',
                'error'
              );
            }
          }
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
  emptyTitle: {
    fontSize: 17,
    fontFamily: FontFamily.bold,
    marginTop: 14,
  },
  emptySub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 17,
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
  multiQrWrap: {
    marginBottom: 12,
  },
  multiQrHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  multiQrTitle: {
    fontSize: 12.5,
    fontFamily: FontFamily.bold,
  },
  addQrMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  addQrMiniText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  savedQrRow: {
    gap: 8,
    paddingRight: 8,
  },
  savedQrChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    maxWidth: 210,
  },
  savedQrChipText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  branchPreviewStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
  },
  branchPreviewText: {
    flex: 1,
    fontSize: 11.5,
    fontFamily: FontFamily.semiBold,
  },
  branchPreviewBackPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  branchPreviewBackText: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
  },
  qrFrame: {
    backgroundColor: '#FFFFFF',
    padding: 18,
    borderRadius: 20,
    marginTop: 18,
    borderWidth: 1,
    borderColor: '#EDE9F7',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  statusPillText: {
    fontSize: 12,
    fontFamily: FontFamily.semiBold,
  },
  appsStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 16,
    paddingHorizontal: 14,
  },
  appMicroBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  appMicroText: {
    fontSize: 10.5,
    fontFamily: FontFamily.semiBold,
  },
  amountCard: {
    marginTop: 12,
    borderRadius: 16,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  amountCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  amountCardTitle: {
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  clearChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  clearChipText: {
    fontSize: 11.5,
    fontFamily: FontFamily.bold,
  },
  presetRow: {
    flexDirection: 'row',
    gap: 8,
  },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetChipText: {
    fontSize: 12.5,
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
  kioskAmountPill: {
    backgroundColor: '#F4EEFC',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 14,
  },
  kioskAmountText: {
    color: '#5F259F',
    fontSize: 13,
    fontFamily: FontFamily.bold,
  },
  fullscreenSub: {
    fontSize: 14,
    fontFamily: FontFamily.bold,
    color: '#111827',
    marginTop: 2,
    marginBottom: 14,
  },
  fullscreenQr: {
    padding: 16,
    backgroundColor: '#FFFFFF',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: '#E5E7EB',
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
  modalFlex: {
    flex: 1,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.5)',
  },
  modalScrollContent: {
    flexGrow: 1,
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
  branchStandeeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderColor: 'rgba(255,255,255,0.24)',
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginTop: 8,
    maxWidth: '85%',
  },
  branchStandeeBadgeText: {
    color: '#FFFFFF',
    fontSize: 11.5,
    fontFamily: FontFamily.semiBold,
  },
  branchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    paddingVertical: 13,
    marginTop: 12,
  },
  branchIconBox: {
    width: 38,
    height: 38,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  branchCopyCol: {
    flex: 1,
    marginRight: 10,
  },
  branchEyebrow: {
    fontSize: 11.5,
    lineHeight: 15,
    fontFamily: FontFamily.medium,
  },
  branchValue: {
    fontSize: 14.5,
    lineHeight: 20,
    fontFamily: FontFamily.bold,
    marginTop: 1,
  },
  branchTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: FontFamily.semiBold,
  },
  branchSub: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  branchEditAccessory: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  branchEditText: {
    fontSize: 12.5,
    fontFamily: FontFamily.semiBold,
  },
  branchAddPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  branchAddPillText: {
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  kioskBranchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F4EEFC',
    borderColor: '#E9D8FD',
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
    marginBottom: 10,
  },
  kioskBranchText: {
    color: '#5F259F',
    fontSize: 12,
    fontFamily: FontFamily.bold,
  },
  branchSheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 16, 26, 0.45)',
    justifyContent: 'flex-end',
  },
  branchSheetKav: {
    width: '100%',
  },
  branchSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
  },
  branchHandleRow: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 4,
  },
  branchHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  branchSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 14,
  },
  branchSheetTitle: {
    fontSize: 18,
    lineHeight: 23,
    fontFamily: FontFamily.bold,
    letterSpacing: -0.3,
  },
  branchVpaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  branchVpaText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: FontFamily.medium,
  },
  branchCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  branchSheetBody: {
    paddingHorizontal: 20,
    paddingTop: 2,
  },
  branchFieldHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  branchSectionLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: FontFamily.semiBold,
    letterSpacing: 0.7,
  },
  branchCharCount: {
    fontSize: 11.5,
    lineHeight: 14,
    fontFamily: FontFamily.medium,
  },
  branchInputShell: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  branchInputText: {
    flex: 1,
    fontSize: 14.5,
    fontFamily: FontFamily.medium,
    paddingVertical: 0,
  },
  branchPresetsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  branchPresetTile: {
    flexBasis: '47%',
    flexGrow: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 13,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  branchPresetText: {
    fontSize: 13,
    lineHeight: 17,
  },
  branchInfoStrip: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 16,
  },
  branchInfoText: {
    flex: 1,
    fontSize: 11.5,
    lineHeight: 16,
    fontFamily: FontFamily.regular,
  },
  branchFooterRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  branchClearBtn: {
    flex: 0.9,
    height: 50,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  branchClearText: {
    fontSize: 14.5,
    fontFamily: FontFamily.semiBold,
  },
  branchSaveBtn: {
    flex: 1.6,
    height: 50,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  branchSaveText: {
    fontSize: 15,
    fontFamily: FontFamily.bold,
    color: '#FFFFFF',
  },
});
