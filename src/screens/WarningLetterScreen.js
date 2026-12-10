import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../theme';
import { fmtDate } from '../datefmt';
import { acknowledgeWarningLetter, getMyWarningLetters } from '../warningLetterApi';

const TYPE_META = {
  SP1: { label: 'SP 1', heading: 'SURAT PERINGATAN PERTAMA', color: colors.yellow },
  SP2: { label: 'SP 2', heading: 'SURAT PERINGATAN KEDUA', color: colors.orange || '#fb923c' },
  SP3: { label: 'SP 3', heading: 'SURAT PERINGATAN KETIGA', color: colors.red },
  PHK: { label: 'PHK', heading: 'SURAT PEMUTUSAN HUBUNGAN KERJA', color: colors.red },
};

function TypeBadge({ type }) {
  const meta = TYPE_META[type] || { label: type, color: colors.muted };
  return (
    <View style={[styles.badge, { backgroundColor: meta.color + '22', borderColor: meta.color + '55' }]}>
      <Text style={[styles.badgeText, { color: meta.color }]}>{meta.label}</Text>
    </View>
  );
}

function Header({ title, onBack }) {
  return (
    <View style={styles.topBar}>
      <TouchableOpacity onPress={onBack} style={styles.backBtn}>
        <MaterialIcons name="arrow-back" size={22} color={colors.text} />
      </TouchableOpacity>
      <Text style={styles.topTitle}>{title}</Text>
      <View style={{ width: 36 }} />
    </View>
  );
}

function LetterDetail({ letter, user, onAcknowledged }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const meta = TYPE_META[letter.type] || { heading: letter.type };

  async function acknowledge() {
    setBusy(true);
    setErr('');
    try {
      const res = await acknowledgeWarningLetter(letter.id);
      if (res?.data) onAcknowledged(res.data);
    } catch (e) {
      setErr(e.message || 'Gagal mengirim konfirmasi.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.detail}>
      <View style={styles.paper}>
        <Text style={styles.company}>{letter.company || user?.company?.name || 'GGC LINK GROUP'}</Text>
        <View style={styles.divider} />
        <Text style={styles.heading}>{meta.heading}</Text>
        <Text style={styles.subTitle}>{letter.title}</Text>

        <View style={styles.metaBox}>
          <Text style={styles.metaLine}>Nama: <Text style={styles.metaStrong}>{user?.fullname || '-'}</Text></Text>
          <Text style={styles.metaLine}>NIK: {user?.employee_id || '-'}</Text>
          <Text style={styles.metaLine}>Tanggal terbit: {fmtDate(letter.issue_date)}</Text>
          {letter.effective_date ? (
            <Text style={styles.metaLine}>Tanggal efektif: {fmtDate(letter.effective_date)}</Text>
          ) : null}
          {letter.issued_by ? <Text style={styles.metaLine}>Diterbitkan oleh: {letter.issued_by}</Text> : null}
        </View>

        <Text style={styles.body}>{letter.content}</Text>
      </View>

      {letter.acknowledged_at ? (
        <View style={styles.ackDone}>
          <MaterialIcons name="check-circle" size={18} color={colors.green} />
          <Text style={styles.ackDoneText}>
            Sudah kamu konfirmasi pada {fmtDate(letter.acknowledged_at)}
          </Text>
        </View>
      ) : (
        <TouchableOpacity style={styles.ackBtn} onPress={acknowledge} disabled={busy} activeOpacity={0.8}>
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <MaterialIcons name="task-alt" size={18} color="#fff" />
              <Text style={styles.ackBtnText}>Saya Sudah Membaca Surat Ini</Text>
            </>
          )}
        </TouchableOpacity>
      )}
      {err ? <Text style={styles.err}>{err}</Text> : null}
      <Text style={styles.hint}>
        Ada pertanyaan atau keberatan atas surat ini? Silakan hubungi tim HR.
      </Text>
    </ScrollView>
  );
}

export default function WarningLetterScreen({ user, onBack, initialLetterId }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState(initialLetterId || null);

  const load = useCallback(async () => {
    try {
      const res = await getMyWarningLetters();
      setItems(res?.data || []);
      setError('');
    } catch (e) {
      setError(e.message || 'Gagal memuat surat peringatan.');
    }
  }, []);

  useEffect(() => {
    (async () => {
      await load();
      setLoading(false);
    })();
  }, [load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  const selected = selectedId ? items.find((i) => String(i.id) === String(selectedId)) : null;

  if (selected) {
    return (
      <View style={styles.container}>
        <Header title="Detail Surat" onBack={() => setSelectedId(null)} />
        <LetterDetail
          letter={selected}
          user={user}
          onAcknowledged={(updated) =>
            setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
          }
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Header title="Surat Peringatan" onBack={onBack} />
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accentLight} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <MaterialIcons name="error-outline" size={32} color={colors.red} />
          <Text style={styles.muted}>{error}</Text>
          <TouchableOpacity onPress={refresh} style={styles.retryBtn}>
            <Text style={styles.retryText}>Coba Lagi</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accentLight} />}
        >
          {items.length === 0 ? (
            <View style={styles.center}>
              <MaterialIcons name="verified-user" size={48} color={colors.green} />
              <Text style={styles.emptyTitle}>Tidak Ada Surat Peringatan</Text>
              <Text style={styles.muted}>Pertahankan kinerja dan kedisiplinanmu.</Text>
            </View>
          ) : (
            items.map((l) => (
              <TouchableOpacity key={l.id} style={styles.card} onPress={() => setSelectedId(l.id)} activeOpacity={0.75}>
                <View style={styles.cardTop}>
                  <TypeBadge type={l.type} />
                  {!l.acknowledged_at ? (
                    <View style={styles.newDot}>
                      <Text style={styles.newDotText}>BELUM DIBACA</Text>
                    </View>
                  ) : (
                    <MaterialIcons name="check-circle" size={16} color={colors.green} />
                  )}
                </View>
                <Text style={styles.cardTitle}>{l.title}</Text>
                <Text style={styles.muted}>Terbit {fmtDate(l.issue_date)}</Text>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingTop: 50,
    paddingBottom: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.cardAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topTitle: { fontSize: 16, fontWeight: 'bold', color: colors.text },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 80, paddingHorizontal: 24 },
  muted: { fontSize: 12, color: colors.muted, textAlign: 'center' },
  emptyTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  retryBtn: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.accent },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  list: { padding: 16, gap: 12, flexGrow: 1 },
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 14,
    gap: 6,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1 },
  badgeText: { fontSize: 11, fontWeight: '800' },
  newDot: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: colors.red + '22' },
  newDotText: { fontSize: 9, fontWeight: '800', color: colors.red, letterSpacing: 0.5 },
  detail: { padding: 16, gap: 14, paddingBottom: 40 },
  paper: { backgroundColor: '#ffffff', borderRadius: 16, padding: 18 },
  company: { fontSize: 13, fontWeight: '900', color: '#0f172a', textAlign: 'center', letterSpacing: 0.5 },
  divider: { height: 2, backgroundColor: '#0f172a', marginVertical: 10 },
  heading: { fontSize: 14, fontWeight: '900', color: '#0f172a', textAlign: 'center', textDecorationLine: 'underline' },
  subTitle: { fontSize: 11, color: '#475569', textAlign: 'center', marginTop: 4 },
  metaBox: { marginTop: 14, marginBottom: 12, gap: 2 },
  metaLine: { fontSize: 12, color: '#334155' },
  metaStrong: { fontWeight: '800', color: '#0f172a' },
  body: { fontSize: 13, lineHeight: 20, color: '#0f172a', textAlign: 'justify' },
  ackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.accent,
    paddingVertical: 14,
    borderRadius: 14,
  },
  ackBtnText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  ackDone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.green + '18',
    borderRadius: 12,
    padding: 12,
  },
  ackDoneText: { color: colors.green, fontWeight: '700', fontSize: 12, flex: 1 },
  err: { color: colors.red, fontSize: 12, textAlign: 'center' },
  hint: { fontSize: 11, color: colors.muted, textAlign: 'center' },
});
