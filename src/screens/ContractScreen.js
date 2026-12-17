import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, FlatList, Linking, RefreshControl, Text, View } from 'react-native';
import { colors } from '../theme';
import { fmtDate, fmtRp } from '../datefmt';
import { Loading, Error } from '../components';
import { Badge, Btn, Empty, TopBar, ui } from '../ui';
import { downloadContractPdf, getContractSignUrl, getMyContracts } from '../mobileApi';

const STATUS = {
  active: { label: 'AKTIF', color: colors.green },
  upcoming: { label: 'AKAN BERJALAN', color: colors.accentLight },
  renewed: { label: 'DIPERPANJANG', color: colors.purple },
  expired: { label: 'BERAKHIR', color: colors.muted },
};

/** Kontrak kerja milik karyawan: unduh PDF & tanda tangan digital (bila HR sudah membuka sesi TTD). */
export default function ContractScreen({ onBack }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(null);
  const appState = useRef(AppState.currentState);

  const load = useCallback(async () => {
    try {
      const json = await getMyContracts();
      setList(json?.data || []);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    // Muat ulang setelah kembali dari halaman tanda tangan di browser
    const sub = AppState.addEventListener('change', (next) => {
      if (appState.current.match(/inactive|background/) && next === 'active') load();
      appState.current = next;
    });
    return () => sub.remove();
  }, [load]);

  async function download(c) {
    setBusy('pdf-' + c.id);
    try {
      await downloadContractPdf(c);
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setBusy(null);
    }
  }

  async function sign(c) {
    setBusy('sign-' + c.id);
    try {
      const url = await getContractSignUrl(c.id);
      await Linking.openURL(url);
    } catch (e) {
      Alert.alert('Belum bisa tanda tangan', e.message);
      load();
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Error message={error} onRetry={load} />;
  if (!list) return <Loading />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar title="Kontrak Kerja" onBack={onBack} />
      <FlatList
        data={list}
        keyExtractor={(c) => String(c.id)}
        contentContainerStyle={ui.pad}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListHeaderComponent={
          <Text style={[ui.sub, { marginBottom: 12 }]}>
            Tanda tangan hanya bisa dilakukan setelah HR membuka sesi tanda tangan (berlaku 60 menit). Anda akan mendapat notifikasi saat kontrak siap ditandatangani.
          </Text>
        }
        ListEmptyComponent={<Empty text="Belum ada kontrak kerja." />}
        renderItem={({ item: c }) => {
          const st = STATUS[c.status] || { label: (c.status || '').toUpperCase(), color: colors.muted };
          return (
            <View style={[ui.card, c.can_sign && { borderColor: colors.yellow }]}>
              <View style={[ui.row, { flexWrap: 'wrap' }]}>
                <Text style={[ui.name, { flex: 1 }]}>{c.contract_number}</Text>
                <Badge label={st.label} color={st.color} />
              </View>
              {c.template ? <Text style={ui.sub}>{c.template}</Text> : null}
              <Text style={ui.text}>
                {fmtDate(c.start_date)} – {c.end_date ? fmtDate(c.end_date) : 'Permanen'}
              </Text>
              <Text style={[ui.sub, { color: colors.green }]}>Gaji pokok {fmtRp(c.salary)}</Text>
              <View style={[ui.row, { flexWrap: 'wrap', marginTop: 8 }]}>
                {c.employee_signed_at ? <Badge label="✍️ SUDAH DITANDATANGANI" color={colors.green} /> : <Badge label="BELUM DITANDATANGANI" color={colors.yellow} />}
                {c.has_emeterai ? <Badge label="✓ BERMETERAI" color={colors.emerald} /> : null}
              </View>
              {c.can_sign ? (
                <Text style={[ui.sub, { color: colors.yellow, marginTop: 8 }]}>
                  Kontrak siap ditandatangani{c.sign_expires_at ? ' (s/d ' + new Date(c.sign_expires_at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + ')' : ''}. Baca isi kontrak terlebih dahulu.
                </Text>
              ) : null}
              <View style={[ui.row, { marginTop: 12 }]}>
                {c.has_pdf ? (
                  <Btn small outline icon="picture-as-pdf" label={c.has_signed_file ? 'Unduh Kontrak Resmi' : 'Unduh PDF'} onPress={() => download(c)} loading={busy === 'pdf-' + c.id} style={{ flex: 1 }} />
                ) : null}
                {c.can_sign ? (
                  <Btn small icon="draw" label="Tanda Tangani" color={colors.emerald} onPress={() => sign(c)} loading={busy === 'sign-' + c.id} style={{ flex: 1 }} />
                ) : null}
              </View>
            </View>
          );
        }}
      />
    </View>
  );
}
