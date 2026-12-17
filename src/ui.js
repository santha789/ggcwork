import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from './theme';

export function TopBar({ title, onBack, right }) {
  return (
    <View style={ui.topbar}>
      <TouchableOpacity style={ui.backBtn} onPress={onBack}>
        <MaterialIcons name="arrow-back" size={22} color={colors.text} />
      </TouchableOpacity>
      <Text style={ui.title} numberOfLines={1}>{title}</Text>
      <View style={{ minWidth: 36, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function Badge({ label, color = colors.muted }) {
  return (
    <View style={[ui.badge, { backgroundColor: color + '22', borderColor: color + '55' }]}>
      <Text style={[ui.badgeText, { color }]}>{label}</Text>
    </View>
  );
}

export function Btn({ label, icon, onPress, color = colors.accent, outline, disabled, loading, small, style }) {
  const bg = outline ? 'transparent' : color;
  const fg = outline ? color : '#fff';
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
      style={[ui.btn, small && ui.btnSmall, { backgroundColor: bg, borderColor: color }, (disabled || loading) && { opacity: 0.5 }, style]}
    >
      {loading ? <ActivityIndicator size="small" color={fg} /> : icon ? <MaterialIcons name={icon} size={small ? 15 : 17} color={fg} /> : null}
      <Text style={[ui.btnText, small && { fontSize: 12 }, { color: fg }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function Field({ label, children, hint }) {
  return (
    <View style={{ marginBottom: 12 }}>
      {label ? <Text style={ui.label}>{label}</Text> : null}
      {children}
      {hint ? <Text style={ui.hint}>{hint}</Text> : null}
    </View>
  );
}

export function Input(props) {
  return <TextInput placeholderTextColor={colors.muted} {...props} style={[ui.input, props.multiline && { minHeight: 80, textAlignVertical: 'top' }, props.style]} />;
}

/** Pilihan dari daftar (modal + pencarian). options: [{ value, label, sub }] */
export function Select({ value, options, onChange, placeholder = 'Pilih…', searchable }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const insets = useSafeAreaInsets();
  const bottomGap = Math.max(insets.bottom, 24) + 12;
  const topGap = Math.max(insets.top, 24) + 16;
  const selected = options.find((o) => String(o.value) === String(value));
  const filtered = q ? options.filter((o) => (o.label + ' ' + (o.sub || '')).toLowerCase().includes(q.toLowerCase())) : options;
  const close = () => {
    setOpen(false);
    setQ('');
  };
  return (
    <>
      <TouchableOpacity style={ui.input} onPress={() => setOpen(true)}>
        <Text style={{ color: selected ? colors.text : colors.muted, flex: 1 }} numberOfLines={1}>
          {selected ? selected.label : placeholder}
        </Text>
        <MaterialIcons name="arrow-drop-down" size={20} color={colors.muted} />
      </TouchableOpacity>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
          <Pressable style={[ui.backdrop, { paddingBottom: bottomGap, paddingTop: topGap, paddingHorizontal: 12 }]} onPress={close}>
            <Pressable style={ui.sheet} onPress={() => {}}>
              <View style={ui.sheetHead}>
                <Text style={ui.sheetTitle}>{placeholder}</Text>
                <TouchableOpacity onPress={close} hitSlop={8}>
                  <MaterialIcons name="close" size={22} color={colors.muted} />
                </TouchableOpacity>
              </View>
              {searchable ? <Input value={q} onChangeText={setQ} placeholder="Cari…" style={{ marginBottom: 8 }} /> : null}
              <FlatList
                data={filtered}
                keyExtractor={(o) => String(o.value)}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
                contentContainerStyle={{ paddingBottom: 6 }}
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={ui.option}
                    onPress={() => {
                      onChange(item.value, item);
                      close();
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={ui.optionText}>{item.label}</Text>
                      {item.sub ? <Text style={ui.hint}>{item.sub}</Text> : null}
                    </View>
                    {String(item.value) === String(value) ? <MaterialIcons name="check" size={18} color={colors.green} /> : null}
                  </TouchableOpacity>
                )}
                ListEmptyComponent={<Text style={[ui.hint, { padding: 12 }]}>Tidak ada data</Text>}
              />
            </Pressable>
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

export function Empty({ text }) {
  return <Text style={{ color: colors.muted, textAlign: 'center', padding: 32 }}>{text}</Text>;
}

export const ui = StyleSheet.create({
  topbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  title: { flex: 1, color: colors.text, fontSize: 17, fontWeight: 'bold' },
  card: { backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, marginBottom: 12 },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1, alignSelf: 'flex-start' },
  badgeText: { fontSize: 10, fontWeight: 'bold' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1 },
  btnSmall: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 10 },
  btnText: { fontWeight: '700', fontSize: 14 },
  label: { color: colors.muted, fontSize: 12, fontWeight: '600', marginBottom: 6 },
  hint: { color: colors.muted, fontSize: 11, marginTop: 4 },
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: colors.text,
    fontSize: 14,
  },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: 16, maxHeight: '78%' },
  sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 },
  sheetTitle: { color: colors.text, fontWeight: 'bold', fontSize: 15 },
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border },
  optionText: { color: colors.text, fontSize: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { color: colors.text, fontWeight: 'bold', fontSize: 14 },
  sub: { color: colors.muted, fontSize: 12, marginTop: 2 },
  text: { color: colors.text, fontSize: 13, marginTop: 6 },
  pad: { padding: 16, paddingBottom: 40 },
});
