import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { FontFamily, ThemePalette } from '@/src/constants/theme';

export function SettingsMenuRow({
  theme,
  icon,
  title,
  subtitle,
  badge,
  badgeTone = 'warning',
  onPress,
  showDivider = false,
}: {
  theme: ThemePalette;
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'warning' | 'success' | 'primary';
  onPress: () => void;
  showDivider?: boolean;
}) {
  const badgeBg =
    badgeTone === 'success'
      ? theme.successLight
      : badgeTone === 'primary'
        ? theme.primaryLight
        : theme.warningLight;
  const badgeColor =
    badgeTone === 'success'
      ? theme.success
      : badgeTone === 'primary'
        ? theme.primaryAccent
        : theme.warning;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={title}
      style={({ pressed }) => [
        sharedStyles.menuRow,
        showDivider && {
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: theme.hairline,
        },
        pressed && { backgroundColor: theme.surfaceAlt },
      ]}
    >
      <View
        style={[sharedStyles.menuIconWrap, { backgroundColor: theme.primaryLight }]}
      >
        <MaterialCommunityIcons
          name={icon}
          size={20}
          color={theme.primaryAccent}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[sharedStyles.menuTitle, { color: theme.text }]}>{title}</Text>
        {subtitle ? (
          <Text
            style={[sharedStyles.menuSub, { color: theme.textMuted }]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
      {badge ? (
        <View style={[sharedStyles.badgePill, { backgroundColor: badgeBg }]}>
          <Text style={[sharedStyles.badgePillText, { color: badgeColor }]}>
            {badge}
          </Text>
        </View>
      ) : null}
      <MaterialCommunityIcons
        name="chevron-right"
        size={20}
        color={theme.textMuted}
      />
    </Pressable>
  );
}

export function SettingsSheetModal({
  visible,
  theme,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  theme: ThemePalette;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={sharedStyles.sheetBackdrop} onPress={onClose}>
          <Pressable
            style={[sharedStyles.sheet, { backgroundColor: theme.surface }]}
            onPress={() => {}}
          >
            <View
              style={[sharedStyles.handle, { backgroundColor: theme.border }]}
            />
            <View style={sharedStyles.sheetHeader}>
              <Text style={[sharedStyles.sheetTitle, { color: theme.text }]}>
                {title}
              </Text>
              <Pressable
                onPress={onClose}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`Close ${title}`}
              >
                <MaterialCommunityIcons
                  name="close"
                  size={22}
                  color={theme.textMuted}
                />
              </Pressable>
            </View>
            <ScrollView
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {children}
              <View style={{ height: 14 }} />
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function SettingsToggleRow({
  theme,
  label,
  sub,
  value,
  onValueChange,
}: {
  theme: ThemePalette;
  label: string;
  sub: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
}) {
  return (
    <View style={[sharedStyles.toggleRow, { borderBottomColor: theme.hairline }]}>
      <View style={{ flex: 1, marginRight: 10 }}>
        <Text style={[sharedStyles.toggleLabel, { color: theme.text }]}>
          {label}
        </Text>
        <Text style={[sharedStyles.toggleSub, { color: theme.textMuted }]}>
          {sub}
        </Text>
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        trackColor={{ false: theme.border, true: theme.primaryMuted }}
        thumbColor={value ? theme.primaryAccent : '#FFFFFF'}
      />
    </View>
  );
}

export const sharedStyles = StyleSheet.create({
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 15,
  },
  menuIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  menuTitle: {
    fontSize: 15,
    fontFamily: FontFamily.semiBold,
  },
  menuSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
  },
  badgePill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginRight: 6,
  },
  badgePillText: {
    fontSize: 10,
    fontFamily: FontFamily.bold,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 15, 24, 0.52)',
    justifyContent: 'flex-end',
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 22,
    maxHeight: '88%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 99,
    alignSelf: 'center',
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  sheetTitle: {
    fontSize: 18,
    fontFamily: FontFamily.extraBold,
    flex: 1,
    marginRight: 10,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toggleLabel: {
    fontSize: 14,
    fontFamily: FontFamily.semiBold,
  },
  toggleSub: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    marginTop: 2,
    lineHeight: 17,
  },
  sectionLabel: {
    fontSize: 11,
    fontFamily: FontFamily.bold,
    textTransform: 'uppercase',
    marginTop: 14,
    marginBottom: 8,
    letterSpacing: 0.5,
  },
  input: {
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 14,
    fontFamily: FontFamily.medium,
  },
  inlineRow: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  smallPrimaryBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  smallPrimaryBtnText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 13,
  },
  fullPrimaryBtn: {
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  fullPrimaryBtnText: {
    color: '#FFFFFF',
    fontFamily: FontFamily.bold,
    fontSize: 14,
  },
  secondaryBtn: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 7,
  },
  secondaryBtnText: {
    fontFamily: FontFamily.bold,
    fontSize: 13,
  },
  infoNote: {
    fontSize: 12,
    fontFamily: FontFamily.regular,
    lineHeight: 17,
    marginTop: 8,
  },
});
