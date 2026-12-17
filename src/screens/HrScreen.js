import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors } from '../theme';
import { fmtDate, fmtRp } from '../datefmt';
import { getJsonApi, getPage } from '../api';
import { Loading, Error } from '../components';
import { Badge, Btn, Empty, Field, Input, Select, TopBar, ui } from '../ui';
import { DateField } from './LeaveScreen';
import { downloadPayrollPdf } from '../payrollPdf';
import {
  approveLeave,
  approveShiftExchange,
  createExperienceLetter,
  createVoucher,
  createWarningLetter,
  downloadLeaveDocument,
  downloadXlsx,
  hrDocuments,
  hrEmployees,
  hrLeaves,
  hrOptions,
  hrPayrolls,
  hrShiftExchanges,
  hrSummary,
  rejectShiftExchange,
} from '../mobileApi';

const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const pad = (n) => String(n).padStart(2, '0');
const todayISO = () => {
  const d = new Date();
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
const STATUS_COLOR = { pending: colors.yellow, approved: colors.green, rejected: colors.red };
const STATUS_LABEL = { pending: 'MENUNGGU', approved: 'DISETUJUI', rejected: 'DITOLAK', canceled: 'DIBATALKAN', cancelled: 'DIBATALKAN' };

export const HR_MENU = [
  { key: 'leaves', label: 'Approve Cuti', icon: 'event-available', color: colors.green, badge: 'pending_leaves' },
  { key: 'shifts', label: 'Tukar Shift', icon: 'swap-horiz', color: colors.accentLight, badge: 'pending_shift_exchanges' },
  { key: 'attendance', label: 'Unduh Kehadiran', icon: 'fact-check', color: colors.emerald },
  { key: 'roster', label: 'Unduh Shift', icon: 'calendar-month', color: colors.purple },
  { key: 'voucher', label: 'Buat Voucher', icon: 'receipt-long', color: colors.yellow },
  { key: 'letter', label: 'Paklaring / Magang', icon: 'workspace-premium', color: colors.pink },
  { key: 'sp', label: 'Beri SP', icon: 'gavel', color: colors.red },
  { key: 'payroll', label: 'Slip Karyawan', icon: 'payments', color: colors.indigo },
];

/** Modal input teks (catatan approve / alasan tolak). */
function PromptModal({ visible, title, placeholder, required, confirmLabel = 'Kirim', confirmColor = colors.accent, onCancel, onConfirm }) {
  const [text, setText] = useState('');
  useEffect(() => {
    if (visible) setText('');
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[ui.backdrop, { justifyContent: 'center', padding: 20 }]}>
        <View style={[ui.card, { marginBottom: 0 }]}>
          <Text style={[ui.name, { marginBottom: 10 }]}>{title}</Text>
          <Input value={text} onChangeText={setText} placeholder={placeholder} multiline maxLength={500} />
          <View style={[ui.row, { marginTop: 12 }]}>
            <Btn outline label="Batal" color={colors.muted} onPress={onCancel} style={{ flex: 1 }} />
            <Btn
              label={confirmLabel}
              color={confirmColor}
              disabled={required && !text.trim()}
              onPress={() => onConfirm(text.trim())}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function useEmployees(includeInactive = false) {
  const [list, setList] = useState([]);
  useEffect(() => {
    hrEmployees('', includeInactive)
      .then((j) => setList((j.data || []).map((u) => ({ value: u.id, label: u.name, sub: [u.employee_id, u.company, u.position, u.is_active ? null : 'Nonaktif'].filter(Boolean).join(' · '), raw: u }))))
      .catch(() => {});
  }, [includeInactive]);
  return list;
}

function MonthYear({ month, year, onChange }) {
  const years = [];
  const now = new Date().getFullYear();
  for (let y = now + 1; y >= now - 3; y--) years.push({ value: y, label: String(y) });
  return (
    <View style={ui.row}>
      <View style={{ flex: 2 }}>
        <Select value={month} options={MONTHS.map((m, i) => ({ value: i + 1, label: m }))} onChange={(v) => onChange(v, year)} placeholder="Bulan" />
      </View>
      <View style={{ flex: 1 }}>
        <Select value={year} options={years} onChange={(v) => onChange(month, v)} placeholder="Tahun" />
      </View>
    </View>
  );
}

// ======================= Beranda HR =======================

function HrHome({ onOpen, summary, reload }) {
  const s = summary || {};
  const [refreshing, setRefreshing] = useState(false);
  return (
    <ScrollView
      contentContainerStyle={ui.pad}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await reload(); setRefreshing(false); }} />}
    >
      <View style={[ui.row, { marginBottom: 12 }]}>
        <StatBox label="Hadir hari ini" value={s.today ? `${s.today.present}/${s.active_employees}` : '-'} color={colors.green} />
        <StatBox label="Terlambat" value={s.today?.late ?? '-'} color={colors.yellow} />
        <StatBox label="Izin/Sakit" value={s.today?.leave ?? '-'} color={colors.accentLight} />
      </View>
      {s.expiring_contracts ? (
        <View style={[ui.card, { borderColor: colors.yellow + '88' }]}>
          <Text style={[ui.name, { color: colors.yellow }]}>⏳ {s.expiring_contracts} kontrak berakhir ≤ 30 hari</Text>
          <Text style={ui.sub}>Belum ada kontrak lanjutan. Perpanjang lewat portal HRM → Karyawan.</Text>
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 }}>
        {HR_MENU.map((m) => {
          const count = m.badge ? s[m.badge] : 0;
          return (
            <TouchableOpacity key={m.key} onPress={() => onOpen(m.key)} style={{ width: '50%', padding: 5 }} activeOpacity={0.8}>
              <View style={[ui.card, { marginBottom: 0, alignItems: 'flex-start', minHeight: 92 }]}>
                <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: m.color + '22', alignItems: 'center', justifyContent: 'center' }}>
                  <MaterialIcons name={m.icon} size={21} color={m.color} />
                </View>
                <Text style={[ui.name, { marginTop: 8 }]}>{m.label}</Text>
                {count ? (
                  <View style={{ position: 'absolute', top: 10, right: 10, backgroundColor: colors.red, borderRadius: 10, minWidth: 20, paddingHorizontal: 5, alignItems: 'center' }}>
                    <Text style={{ color: '#fff', fontSize: 11, fontWeight: 'bold' }}>{count}</Text>
                  </View>
                ) : null}
              </View>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[ui.hint, { marginTop: 14, textAlign: 'center' }]}>
        Semua aksi tercatat di log aktivitas HRM, sama seperti di portal web.
      </Text>
    </ScrollView>
  );
}

function StatBox({ label, value, color }) {
  return (
    <View style={[ui.card, { flex: 1, marginBottom: 0, padding: 10 }]}>
      <Text style={{ color, fontSize: 18, fontWeight: 'bold' }}>{value}</Text>
      <Text style={ui.hint}>{label}</Text>
    </View>
  );
}

// ======================= Approve Cuti =======================

function LeaveApprovals({ onChanged }) {
  const [status, setStatus] = useState('pending');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [prompt, setPrompt] = useState(null);

  const load = useCallback(async () => {
    try {
      const j = await hrLeaves(status);
      setData(j.data || []);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [status]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  async function act(item, st, notes) {
    setBusy(item.id);
    try {
      const r = await approveLeave(item.id, st, notes);
      Alert.alert(r.ok ? 'Berhasil' : 'Gagal', r.message);
      if (r.ok) {
        load();
        onChanged();
      }
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Error message={error} onRetry={load} />;
  return (
    <View style={{ flex: 1 }}>
      <Tabs value={status} onChange={setStatus} options={[{ value: 'pending', label: 'Menunggu' }, { value: 'all', label: 'Semua' }]} />
      {!data ? (
        <Loading />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(x) => String(x.id)}
          contentContainerStyle={ui.pad}
          refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
          ListEmptyComponent={<Empty text={status === 'pending' ? 'Tidak ada pengajuan yang menunggu 🎉' : 'Belum ada data'} />}
          renderItem={({ item }) => (
            <View style={[ui.card, item.exceeds_limit && { borderColor: colors.yellow }]}>
              <View style={ui.row}>
                <View style={{ flex: 1 }}>
                  <Text style={ui.name}>{item.user?.name}</Text>
                  <Text style={ui.sub}>{[item.user?.employee_id, item.user?.company, item.user?.sub_division].filter(Boolean).join(' · ')}</Text>
                </View>
                <Badge label={STATUS_LABEL[item.status] || item.status} color={STATUS_COLOR[item.status] || colors.muted} />
              </View>
              <Text style={[ui.text, { color: colors.accentLight, fontWeight: '600' }]}>
                {item.type} · {item.total_days} hari
              </Text>
              <Text style={ui.sub}>
                {fmtDate(item.start_date)}{item.end_date !== item.start_date ? ' – ' + fmtDate(item.end_date) : ''}
              </Text>
              {item.reason ? <Text style={[ui.text, { fontStyle: 'italic' }]}>"{item.reason}"</Text> : null}
              {item.exceeds_limit ? <Text style={[ui.sub, { color: colors.yellow }]}>⚠️ {item.limit_note}</Text> : null}
              {item.notes ? <Text style={ui.sub}>Catatan HR: {item.notes}</Text> : null}
              {item.approved_by && item.status !== 'pending' ? <Text style={ui.hint}>oleh {item.approved_by}</Text> : null}
              <View style={[ui.row, { marginTop: 10, flexWrap: 'wrap' }]}>
                {item.has_document ? (
                  <Btn small outline icon="attach-file" label="Surat / Lampiran" onPress={() => downloadLeaveDocument(item).catch((e) => Alert.alert('Gagal', e.message))} />
                ) : null}
                {item.status === 'pending' ? (
                  <>
                    <Btn small icon="close" label="Tolak" color={colors.red} loading={busy === item.id} onPress={() => setPrompt({ item, st: 'rejected' })} />
                    <Btn small icon="check" label="Setujui" color={colors.emerald} loading={busy === item.id} onPress={() => setPrompt({ item, st: 'approved' })} />
                  </>
                ) : null}
              </View>
            </View>
          )}
        />
      )}
      <PromptModal
        visible={!!prompt}
        title={prompt?.st === 'approved' ? 'Setujui cuti — catatan (opsional)' : 'Alasan penolakan'}
        placeholder={prompt?.st === 'approved' ? 'mis. Disetujui, semoga lekas sembuh' : 'Tuliskan alasan penolakan'}
        required={prompt?.st === 'rejected'}
        confirmLabel={prompt?.st === 'approved' ? 'Setujui' : 'Tolak'}
        confirmColor={prompt?.st === 'approved' ? colors.emerald : colors.red}
        onCancel={() => setPrompt(null)}
        onConfirm={(notes) => {
          const p = prompt;
          setPrompt(null);
          act(p.item, p.st, notes);
        }}
      />
    </View>
  );
}

function Tabs({ value, onChange, options }) {
  return (
    <View style={[ui.row, { paddingHorizontal: 16, paddingTop: 12 }]}>
      {options.map((o) => (
        <TouchableOpacity
          key={o.value}
          onPress={() => onChange(o.value)}
          style={{ paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, backgroundColor: value === o.value ? colors.accent : colors.card, borderWidth: 1, borderColor: colors.border }}
        >
          <Text style={{ color: value === o.value ? '#fff' : colors.muted, fontWeight: '600', fontSize: 12 }}>{o.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

// ======================= Tukar Shift =======================

function ShiftApprovals({ onChanged }) {
  const [status, setStatus] = useState('pending');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);
  const [rejecting, setRejecting] = useState(null);

  const load = useCallback(async () => {
    try {
      const j = await hrShiftExchanges(status);
      setData(j.data || []);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [status]);
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  async function run(item, fn) {
    setBusy(item.id);
    try {
      const r = await fn();
      Alert.alert(r.ok ? 'Berhasil' : 'Gagal', r.message);
      if (r.ok) {
        load();
        onChanged();
      }
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Error message={error} onRetry={load} />;
  return (
    <View style={{ flex: 1 }}>
      <Tabs value={status} onChange={setStatus} options={[{ value: 'pending', label: 'Menunggu' }, { value: 'all', label: 'Semua' }]} />
      {!data ? (
        <Loading />
      ) : (
        <FlatList
          data={data}
          keyExtractor={(x) => String(x.id)}
          contentContainerStyle={ui.pad}
          refreshControl={<RefreshControl refreshing={false} onRefresh={load} />}
          ListEmptyComponent={<Empty text={status === 'pending' ? 'Tidak ada pengajuan tukar shift 🎉' : 'Belum ada data'} />}
          renderItem={({ item }) => (
            <View style={ui.card}>
              <View style={ui.row}>
                <View style={{ flex: 1 }}>
                  <Text style={ui.name}>{item.user?.name}</Text>
                  <Text style={ui.sub}>{[item.request_number, item.user?.sub_division].filter(Boolean).join(' · ')}</Text>
                </View>
                <Badge label={STATUS_LABEL[item.status] || (item.status || '').toUpperCase()} color={STATUS_COLOR[item.status] || colors.muted} />
              </View>
              <Text style={ui.text}>
                📅 {fmtDate(item.date, { weekday: 'short' })} · shift sekarang <Text style={{ fontWeight: 'bold' }}>{item.current_shift}</Text>
              </Text>
              {item.target_user ? (
                <Text style={ui.text}>
                  🔄 Tukar dengan <Text style={{ fontWeight: 'bold' }}>{item.target_user}</Text> ({item.target_shift}
                  {item.target_date && item.target_date !== item.date ? ', ' + fmtDate(item.target_date, { weekday: 'short' }) : ''})
                </Text>
              ) : (
                <Text style={ui.text}>➡️ Minta jadi <Text style={{ fontWeight: 'bold' }}>{item.requested_shift}</Text></Text>
              )}
              {item.reason ? <Text style={[ui.sub, { fontStyle: 'italic' }]}>"{item.reason}"</Text> : null}
              {item.status === 'pending' ? (
                <View style={[ui.row, { marginTop: 10 }]}>
                  <Btn small icon="close" label="Tolak" color={colors.red} loading={busy === item.id} onPress={() => setRejecting(item)} style={{ flex: 1 }} />
                  <Btn
                    small
                    icon="check"
                    label="Setujui"
                    color={colors.emerald}
                    loading={busy === item.id}
                    style={{ flex: 1 }}
                    onPress={() =>
                      Alert.alert('Setujui tukar shift?', 'Jadwal roster akan otomatis diperbarui.', [
                        { text: 'Batal', style: 'cancel' },
                        { text: 'Setujui', onPress: () => run(item, () => approveShiftExchange(item.id)) },
                      ])
                    }
                  />
                </View>
              ) : null}
            </View>
          )}
        />
      )}
      <PromptModal
        visible={!!rejecting}
        title="Alasan penolakan tukar shift"
        placeholder="Tuliskan alasan"
        required
        confirmLabel="Tolak"
        confirmColor={colors.red}
        onCancel={() => setRejecting(null)}
        onConfirm={(reason) => {
          const it = rejecting;
          setRejecting(null);
          run(it, () => rejectShiftExchange(it.id, reason));
        }}
      />
    </View>
  );
}

// ======================= Unduh Kehadiran & Shift =======================

function ExportForm({ kind }) {
  const now = new Date();
  const [mode, setMode] = useState(kind === 'roster' ? 'roster' : 'recap');
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [start, setStart] = useState(todayISO());
  const [end, setEnd] = useState(todayISO());
  const [companyId, setCompanyId] = useState('');
  const [companies, setCompanies] = useState([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    hrOptions().then((j) => setCompanies(j.data?.companies || [])).catch(() => {});
  }, []);

  async function go() {
    const c = companyId ? `&company_id=${companyId}` : '';
    let path;
    let name;
    if (mode === 'daily') {
      path = `/attendance/daily/export?start_date=${start}&end_date=${end}${c}`;
      name = `Kehadiran ${start}${end !== start ? ' sd ' + end : ''}.xlsx`;
    } else if (mode === 'summary') {
      path = `/attendance/summary/export?month=${month}&year=${year}${c}`;
      name = `Ringkasan Kehadiran ${MONTHS[month - 1]} ${year}.xlsx`;
    } else if (mode === 'recap') {
      path = `/attendance/recap/export?mode=monthly&month=${month}&year=${year}${c}`;
      name = `Rekap Kehadiran ${MONTHS[month - 1]} ${year}.xlsx`;
    } else {
      path = `/roster/export-excel?month=${month}&year=${year}${c}`;
      name = `Jadwal Shift ${MONTHS[month - 1]} ${year}.xlsx`;
    }
    setBusy(true);
    try {
      await downloadXlsx(path, name);
    } catch (e) {
      Alert.alert('Gagal mengunduh', e.message);
    } finally {
      setBusy(false);
    }
  }

  const modes =
    kind === 'roster'
      ? [{ value: 'roster', label: 'Jadwal Shift Bulanan (Excel)' }]
      : [
          { value: 'recap', label: 'Rekap Bulanan (Excel)' },
          { value: 'summary', label: 'Ringkasan Bulanan (Excel)' },
          { value: 'daily', label: 'Harian / Rentang Tanggal (Excel)' },
        ];

  return (
    <ScrollView contentContainerStyle={ui.pad} keyboardShouldPersistTaps="handled">
      <Field label="Jenis laporan">
        <Select value={mode} options={modes} onChange={setMode} placeholder="Jenis laporan" />
      </Field>
      {mode === 'daily' ? (
        <View style={ui.row}>
          <View style={{ flex: 1 }}>
            <Field label="Dari"><DateField value={start} minDate="2020-01-01" onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} /></Field>
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Sampai"><DateField value={end} minDate={start} onChange={setEnd} /></Field>
          </View>
        </View>
      ) : (
        <Field label="Periode">
          <MonthYear month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        </Field>
      )}
      <Field label="PT (opsional)">
        <Select
          value={companyId}
          options={[{ value: '', label: 'Semua PT' }, ...companies.map((c) => ({ value: c.id, label: c.name }))]}
          onChange={setCompanyId}
          placeholder="Semua PT"
        />
      </Field>
      <Btn icon="download" label="Unduh Excel" onPress={go} loading={busy} />
      <Text style={[ui.hint, { marginTop: 10 }]}>File akan dibuka di menu "Bagikan" — simpan ke Drive, kirim via WhatsApp, atau buka dengan Excel/Sheets.</Text>
    </ScrollView>
  );
}

// ======================= Voucher =======================

function VoucherForm({ onDone }) {
  const [opts, setOpts] = useState(null);
  const employees = useEmployees(false);
  const [f, setF] = useState({ title: '', date: todayISO(), user_id: '', recipient_name: '', bank_name: '', bank_account_name: '', bank_account_number: '', payment_method: 'transfer', notes: '', status: 'submitted', created_by_name: '', approved_by_name: '' });
  const [items, setItems] = useState([{ description: '', amount: '' }]);
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    hrOptions()
      .then((j) => {
        setOpts(j.data);
        setNumber(j.data.voucher_number);
        setF((p) => ({ ...p, ...j.data.voucher_defaults }));
      })
      .catch((e) => Alert.alert('Gagal', e.message));
  }, []);

  useEffect(() => {
    // Nomor voucher mengikuti bulan tanggal voucher
    getJsonApi(`/expense-vouchers/next-number?date=${f.date}`).then((j) => j?.voucher_number && setNumber(j.voucher_number)).catch(() => {});
  }, [f.date]);

  const total = items.reduce((s, it) => s + (Number(String(it.amount).replace(/\D/g, '')) || 0), 0);

  async function save() {
    if (!f.title.trim()) return Alert.alert('Lengkapi', 'Isi judul / keperluan voucher.');
    const clean = items.filter((it) => it.description.trim() && Number(String(it.amount).replace(/\D/g, '')) > 0);
    if (!clean.length) return Alert.alert('Lengkapi', 'Isi minimal 1 rincian dengan nominal.');
    setBusy(true);
    try {
      const r = await createVoucher({
        ...f,
        voucher_number: number,
        user_id: f.user_id || null,
        items: clean.map((it) => ({ item_date: f.date, description: it.description.trim(), amount: Number(String(it.amount).replace(/\D/g, '')) })),
      });
      Alert.alert(r.ok ? 'Voucher dibuat' : 'Gagal', r.ok ? `${number} · ${fmtRp(total)}` : r.message);
      if (r.ok) onDone();
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setBusy(false);
    }
  }

  if (!opts) return <Loading />;
  return (
    <ScrollView contentContainerStyle={ui.pad} keyboardShouldPersistTaps="handled">
      <Text style={[ui.sub, { marginBottom: 10 }]}>No. Voucher: <Text style={{ color: colors.accentLight, fontWeight: 'bold' }}>{number}</Text></Text>
      <Field label="Judul / Keperluan *"><Input value={f.title} onChangeText={(v) => set('title', v)} placeholder="mis. Cuci Mobil Desember 2026" /></Field>
      <Field label="Tanggal"><DateField value={f.date} minDate="2020-01-01" onChange={(v) => set('date', v)} /></Field>
      <Field label="Penerima (karyawan, opsional)">
        <Select
          searchable
          value={f.user_id}
          options={[{ value: '', label: '— Bukan karyawan —' }, ...employees]}
          onChange={(v, o) => setF((p) => ({ ...p, user_id: v, recipient_name: o?.raw?.name || p.recipient_name }))}
          placeholder="Pilih karyawan"
        />
      </Field>
      <Field label="Nama Penerima"><Input value={f.recipient_name} onChangeText={(v) => set('recipient_name', v)} placeholder="Nama penerima" /></Field>
      <Field label="Metode Bayar">
        <Select value={f.payment_method} options={[{ value: 'transfer', label: 'Transfer Bank' }, { value: 'cash', label: 'Tunai (Cash)' }, { value: 'other', label: 'Lainnya' }]} onChange={(v) => set('payment_method', v)} />
      </Field>
      {f.payment_method === 'transfer' ? (
        <>
          <Field label="Bank"><Input value={f.bank_name} onChangeText={(v) => set('bank_name', v)} placeholder="BCA / Mandiri / …" /></Field>
          <Field label="Atas Nama Rekening"><Input value={f.bank_account_name} onChangeText={(v) => set('bank_account_name', v)} /></Field>
          <Field label="No. Rekening"><Input value={f.bank_account_number} onChangeText={(v) => set('bank_account_number', v)} keyboardType="number-pad" /></Field>
        </>
      ) : null}

      <Text style={[ui.label, { marginTop: 4 }]}>Rincian *</Text>
      {items.map((it, i) => (
        <View key={i} style={[ui.row, { marginBottom: 8 }]}>
          <Input style={{ flex: 2 }} value={it.description} onChangeText={(v) => setItems((p) => p.map((x, j) => (j === i ? { ...x, description: v } : x)))} placeholder="Keterangan" />
          <Input
            style={{ flex: 1 }}
            value={it.amount ? Number(String(it.amount).replace(/\D/g, '')).toLocaleString('id-ID') : ''}
            onChangeText={(v) => setItems((p) => p.map((x, j) => (j === i ? { ...x, amount: v.replace(/\D/g, '') } : x)))}
            placeholder="Rp"
            keyboardType="number-pad"
          />
          {items.length > 1 ? (
            <TouchableOpacity onPress={() => setItems((p) => p.filter((_, j) => j !== i))}>
              <MaterialIcons name="remove-circle" size={22} color={colors.red} />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}
      <Btn small outline icon="add" label="Tambah rincian" onPress={() => setItems((p) => [...p, { description: '', amount: '' }])} style={{ alignSelf: 'flex-start', marginBottom: 12 }} />
      <Text style={[ui.name, { color: colors.green, marginBottom: 12 }]}>Total: {fmtRp(total)}</Text>

      <Field label="Catatan"><Input value={f.notes} onChangeText={(v) => set('notes', v)} multiline /></Field>
      <Field label="Status">
        <Select value={f.status} options={[{ value: 'draft', label: 'Draft' }, { value: 'submitted', label: 'Diajukan' }, { value: 'approved', label: 'Disetujui' }, { value: 'paid', label: 'Lunas' }]} onChange={(v) => set('status', v)} />
      </Field>
      <View style={ui.row}>
        <View style={{ flex: 1 }}><Field label="Dibuat oleh"><Input value={f.created_by_name} onChangeText={(v) => set('created_by_name', v)} /></Field></View>
        <View style={{ flex: 1 }}><Field label="Disetujui oleh"><Input value={f.approved_by_name} onChangeText={(v) => set('approved_by_name', v)} /></Field></View>
      </View>
      <Btn icon="save" label="Simpan Voucher" onPress={save} loading={busy} />
      <Text style={[ui.hint, { marginTop: 10 }]}>Cetak / ekspor Excel voucher tetap lewat portal HRM → Voucher.</Text>
    </ScrollView>
  );
}

// ======================= Paklaring / Magang =======================

function LetterForm({ onDone }) {
  const employees = useEmployees(true);
  const [signatories, setSignatories] = useState([]);
  const [f, setF] = useState({ letter_type: 'paklaring', user_id: '', start_date: '', end_date: todayISO(), signatory_user_id: '', notes: '' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    hrOptions().then((j) => setSignatories((j.data?.signatories || []).map((s) => ({ value: s.id, label: s.name, sub: s.position })))).catch(() => {});
  }, []);

  async function save() {
    if (!f.user_id || !f.start_date || !f.end_date || !f.signatory_user_id) return Alert.alert('Lengkapi', 'Pilih karyawan, periode, dan penandatangan.');
    setBusy(true);
    try {
      const r = await createExperienceLetter(f);
      Alert.alert(r.ok ? 'Surat diterbitkan' : 'Gagal', r.ok ? r.message + '\n\nCetak surat lewat portal HRM → Surat Paklaring & Magang.' : r.message);
      if (r.ok) onDone();
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={ui.pad} keyboardShouldPersistTaps="handled">
      <Field label="Jenis surat">
        <Select value={f.letter_type} options={[{ value: 'paklaring', label: 'Paklaring (Surat Keterangan Kerja)' }, { value: 'magang', label: 'Sertifikat / Surat Keterangan Magang' }]} onChange={(v) => set('letter_type', v)} />
      </Field>
      <Field label="Karyawan *">
        <Select
          searchable
          value={f.user_id}
          options={employees}
          onChange={(v, o) => setF((p) => ({ ...p, user_id: v, start_date: o?.raw?.join_date || p.start_date }))}
          placeholder="Pilih karyawan"
        />
      </Field>
      <View style={ui.row}>
        <View style={{ flex: 1 }}><Field label="Mulai bekerja *"><DateField value={f.start_date} minDate="2000-01-01" onChange={(v) => set('start_date', v)} /></Field></View>
        <View style={{ flex: 1 }}><Field label="Sampai *"><DateField value={f.end_date} minDate={f.start_date || '2000-01-01'} onChange={(v) => set('end_date', v)} /></Field></View>
      </View>
      <Field label="Penandatangan *">
        <Select searchable value={f.signatory_user_id} options={signatories} onChange={(v) => set('signatory_user_id', v)} placeholder="Pilih penandatangan" />
      </Field>
      <Field label="Catatan (opsional)"><Input value={f.notes} onChangeText={(v) => set('notes', v)} multiline /></Field>
      <Btn icon="workspace-premium" label="Terbitkan Surat" onPress={save} loading={busy} />
    </ScrollView>
  );
}

// ======================= Surat Peringatan =======================

function WarningForm({ onDone }) {
  const employees = useEmployees(false);
  const [f, setF] = useState({ user_id: '', type: 'SP1', title: 'Surat Peringatan Pertama (SP1)', content: '', issue_date: todayISO(), effective_date: '' });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const TITLES = { SP1: 'Surat Peringatan Pertama (SP1)', SP2: 'Surat Peringatan Kedua (SP2)', SP3: 'Surat Peringatan Ketiga (SP3)', PHK: 'Surat Pemutusan Hubungan Kerja (PHK)' };

  function save() {
    if (!f.user_id || !f.title.trim() || !f.content.trim()) return Alert.alert('Lengkapi', 'Pilih karyawan, isi judul dan isi surat.');
    const emp = employees.find((e) => e.value === f.user_id);
    Alert.alert('Terbitkan ' + f.type + '?', `Surat akan dikirim ke ${emp?.label || 'karyawan'} lewat notifikasi GGC Work dan harus dikonfirmasi.`, [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Terbitkan',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            const r = await createWarningLetter({ ...f, effective_date: f.effective_date || null });
            Alert.alert(r.ok ? 'SP diterbitkan' : 'Gagal', r.message);
            if (r.ok) onDone();
          } catch (e) {
            Alert.alert('Gagal', e.message);
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={ui.pad} keyboardShouldPersistTaps="handled">
      <Field label="Karyawan *">
        <Select searchable value={f.user_id} options={employees} onChange={(v) => set('user_id', v)} placeholder="Pilih karyawan" />
      </Field>
      <Field label="Jenis *">
        <Select value={f.type} options={['SP1', 'SP2', 'SP3', 'PHK'].map((t) => ({ value: t, label: TITLES[t] }))} onChange={(v) => setF((p) => ({ ...p, type: v, title: TITLES[v] }))} />
      </Field>
      <Field label="Judul *"><Input value={f.title} onChangeText={(v) => set('title', v)} /></Field>
      <Field label="Isi surat / pelanggaran *" hint="Jelaskan pelanggaran, tanggal kejadian, dan konsekuensinya.">
        <Input value={f.content} onChangeText={(v) => set('content', v)} multiline style={{ minHeight: 140 }} />
      </Field>
      <View style={ui.row}>
        <View style={{ flex: 1 }}><Field label="Tanggal terbit"><DateField value={f.issue_date} minDate="2020-01-01" onChange={(v) => set('issue_date', v)} /></Field></View>
        <View style={{ flex: 1 }}><Field label="Berlaku (opsional)"><DateField value={f.effective_date} minDate={f.issue_date} onChange={(v) => set('effective_date', v)} /></Field></View>
      </View>
      <Btn icon="gavel" label={'Terbitkan ' + f.type} color={colors.red} onPress={save} loading={busy} />
    </ScrollView>
  );
}

// ======================= Slip Gaji Karyawan =======================

function PayrollList() {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      const j = await hrPayrolls(month, year, search);
      setData(j);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, [month, year, search]);
  useEffect(() => {
    setData(null);
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  async function slip(p) {
    setBusy(p.id);
    try {
      const detail = await getPage(`/payroll/${p.id}`);
      await downloadPayrollPdf(detail.payroll || detail.payrolls || p);
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: 16, paddingBottom: 0 }}>
        <MonthYear month={month} year={year} onChange={(m, y) => { setMonth(m); setYear(y); }} />
        <Input value={search} onChangeText={setSearch} placeholder="Cari nama / NIP…" style={{ marginTop: 8 }} />
        <Text style={[ui.hint, { color: colors.yellow }]}>🔒 Data gaji bersifat rahasia — jangan dibagikan selain ke karyawan yang bersangkutan.</Text>
      </View>
      {error ? (
        <Error message={error} onRetry={load} />
      ) : !data ? (
        <Loading />
      ) : (
        <FlatList
          data={data.data || []}
          keyExtractor={(x) => String(x.id)}
          contentContainerStyle={ui.pad}
          ListHeaderComponent={data.data?.length ? <Text style={[ui.sub, { marginBottom: 8 }]}>{data.data.length} slip · total {fmtRp(data.total_net)}</Text> : null}
          ListEmptyComponent={<Empty text="Belum ada payroll untuk periode ini." />}
          renderItem={({ item }) => (
            <TouchableOpacity style={ui.card} onPress={() => slip(item)} disabled={busy === item.id}>
              <View style={ui.row}>
                <View style={{ flex: 1 }}>
                  <Text style={ui.name}>{item.user?.name}</Text>
                  <Text style={ui.sub}>{[item.user?.employee_id, item.user?.company, item.status?.toUpperCase()].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={{ color: colors.green, fontWeight: 'bold' }}>{fmtRp(item.net_salary)}</Text>
                <MaterialIcons name={busy === item.id ? 'hourglass-top' : 'picture-as-pdf'} size={20} color={colors.accentLight} />
              </View>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

// ======================= Kontainer =======================

const TITLES = {
  home: 'Mode HR',
  leaves: 'Approve Cuti',
  shifts: 'Approve Tukar Shift',
  attendance: 'Unduh Kehadiran',
  roster: 'Unduh Jadwal Shift',
  voucher: 'Buat Voucher',
  letter: 'Paklaring / Magang',
  sp: 'Beri Surat Peringatan',
  payroll: 'Slip Gaji Karyawan',
};

export default function HrScreen({ onBack, initialView = 'home' }) {
  const [view, setView] = useState(initialView);
  const [summary, setSummary] = useState(null);
  const [error, setError] = useState('');

  const loadSummary = useCallback(async () => {
    try {
      const j = await hrSummary();
      setSummary(j.data);
      setError('');
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const back = () => (view === 'home' ? onBack() : (setView('home'), loadSummary()));
  const done = () => {
    setView('home');
    loadSummary();
  };

  let body;
  if (error && view === 'home') body = <Error message={error} onRetry={loadSummary} />;
  else if (view === 'leaves') body = <LeaveApprovals onChanged={loadSummary} />;
  else if (view === 'shifts') body = <ShiftApprovals onChanged={loadSummary} />;
  else if (view === 'attendance') body = <ExportForm kind="attendance" />;
  else if (view === 'roster') body = <ExportForm kind="roster" />;
  else if (view === 'voucher') body = <VoucherForm onDone={done} />;
  else if (view === 'letter') body = <LetterForm onDone={done} />;
  else if (view === 'sp') body = <WarningForm onDone={done} />;
  else if (view === 'payroll') body = <PayrollList />;
  else body = summary ? <HrHome summary={summary} onOpen={setView} reload={loadSummary} /> : <Loading />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar title={TITLES[view] || 'Mode HR'} onBack={back} />
      {body}
    </View>
  );
}
