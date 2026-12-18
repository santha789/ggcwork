import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import { canAccessHrMenu, hrSummary, isPklOrMagang } from '../mobileApi';
import { HR_MENU } from './HrScreen';
import { getPage } from '../api';
import { htOptions } from '../htApi';
import { getMyWarningLetters } from '../warningLetterApi';
import { Loading, Error } from '../components';
import { colors } from '../theme';
import { fmtDate } from '../datefmt';

import AsyncStorage from '@react-native-async-storage/async-storage';

function todayLabel() {
  return fmtDate(new Date(), { weekday: 'long' });
}

function contractInfo(profile) {
  if (!profile) return null;
  const contracts = profile.contracts || [];
  const active = contracts.find((c) => c.status === 'active') || contracts[0];
  const endDate = active?.end_date || profile.end_date;
  if (!endDate) return null;

  const end = new Date(endDate + 'T00:00:00');
  const now = new Date();
  const daysLeft = Math.max(
    0,
    Math.round((end - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000)
  );

  let color = colors.green;
  if (daysLeft <= 7) {
    color = colors.red;
  } else if (daysLeft <= 30) {
    color = colors.yellow;
  }

  const endFmt = fmtDate(end, { month: 'long' });

  return {
    number: active?.contract_number || '',
    endDate,
    endFmt,
    daysLeft,
    color,
  };
}

function computeMyStats(attData) {
  const month = attData.month || new Date().getMonth() + 1;
  const year = attData.year || new Date().getFullYear();
  const daysInMonth = attData.daysInMonth || 31;
  const myId = attData.myId;

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  const attByDate = {};
  (attData.attendances[String(myId)] || []).forEach((a) => {
    attByDate[a.date] = a;
  });
  const rosterByDate = {};
  (attData.rosters[String(myId)] || []).forEach((r) => {
    rosterByDate[r.date] = r;
  });

  let scheduled = 0;
  let hadir = 0;
  let telat = 0;
  let alpha = 0;
  let cuti = 0;

  for (let d = 1; d <= daysInMonth; d++) {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (date > todayStr) break;
    const roster = rosterByDate[date];
    if (roster && (roster.is_day_off || !roster.shift_id)) continue;
    const att = attByDate[date];
    if (date === todayStr && !att) continue;
    scheduled += 1;
    const status = att?.status;
    if (status === 'TAP' || status === 'Hadir' || status === 'Telat' || status === 'TAM') {
      hadir += 1;
      if ((att?.late_minutes || 0) > 0) telat += 1;
    } else if (status === 'Izin' || status === 'Sakit' || status === 'Cuti') {
      cuti += 1;
    } else if (date < todayStr) {
      alpha += 1;
    }
  }

  const pct = scheduled > 0 ? Math.round((hadir / scheduled) * 100) : 0;
  return { month, year, scheduled, hadir, telat, alpha, cuti, pct };
}

function QuickCircle({ label, value, icon, color, onPress }) {
  return (
    <TouchableOpacity
      style={styles.quickItem}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={[styles.quickIcon, { backgroundColor: color + '22' }]}>
        <MaterialIcons name={icon} size={24} color={color} />
        {value !== null && value !== undefined && value > 0 ? (
          <View style={[styles.quickBadge, { backgroundColor: color }]}>
            <Text style={styles.quickBadgeText}>
              {value > 99 ? '99+' : value}
            </Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.quickLabel}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function DashboardScreen({ user, initial, onNavigate, onOpenAttendance, onOpenShift, onOpenPayroll, onOpenLeave, onOpenPerformance, onOpenAsset, onOpenPoin, onOpenTagihan, onOpenKPI, onOpenPengumuman, onOpenHT, onOpenWarning, onOpenContract, onOpenHr }) {
  const isHr = canAccessHrMenu(user);
  const restricted = isPklOrMagang(user);
  const [hrStats, setHrStats] = useState(null);
  const [dash, setDash] = useState(initial || null);
  const [attData, setAttData] = useState(null);
  const [profile, setProfile] = useState(null);
  const [announcements, setAnnouncements] = useState([]);
  const [unreadSpCount, setUnreadSpCount] = useState(0);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [htAvailable, setHtAvailable] = useState(true);
  const [pageW, setPageW] = useState(0);
  const [page, setPage] = useState(0);
  const moreRef = useRef(null);

  const load = useCallback(async () => {
    if (isHr) hrSummary().then((j) => setHrStats(j.data)).catch(() => {});
    try {
      const [d, a, p, annRes] = await Promise.all([
        getPage('/dashboard'),
        getPage('/attendance/summary'),
        getPage('/profile'),
        restricted
          ? Promise.resolve({ announcements: [] })
          : getPage('/announcements').catch(() => ({ announcements: [] })),
      ]);
      setDash(d);
      setAttData({ ...a, myId: user?.id });
      setProfile(p.userProfile || null);

      if (restricted) {
        setAnnouncements([]);
      } else {
        const readRaw = await AsyncStorage.getItem('@ggcwork/read_announcements');
        const readIds = readRaw ? JSON.parse(readRaw) : [];
        const annList = (annRes?.announcements || []).map((i) => ({
          ...i,
          is_read: i.is_read || readIds.includes(String(i.id)),
        }));
        setAnnouncements(annList);
      }
      setError('');
    } catch (e) {
      setError(e.message);
    }
    if (!restricted) {
      try {
        const sp = await getMyWarningLetters();
        setUnreadSpCount(sp?.unacknowledged_count || 0);
      } catch (e) {
        // endpoint SP opsional (server lama) -> abaikan
      }
    } else {
      setUnreadSpCount(0);
    }
    try {
      const htData = await htOptions();
      setHtAvailable(htData.ht_feature_available !== false);
    } catch (e) {
      setHtAvailable(true);
    }
  }, [user, isHr, restricted]);

  useEffect(() => {
    if (initial) setDash(initial);
  }, [initial]);

  useEffect(() => {
    if (!dash || !attData) load();
  }, [dash, attData, load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  if (error) return <Error message={error} onRetry={load} />;
  // Render segera begitu dash tersedia (diseed dari login/cache); stats
  // attendance ditampilkan default dulu sampai attData selesai dimuat.
  if (!dash) return <Loading />;

  const s = attData
    ? computeMyStats(attData)
    : { month: 0, year: 0, scheduled: 0, hadir: 0, telat: 0, alpha: 0, cuti: 0, pct: 0 };
  const pendingLeaves = dash.pendingLeaves || [];
  const kontrak = restricted ? null : contractInfo(profile);
  const unreadAnnouncements = (announcements || []).filter((i) => !i.is_read);
  const unreadAnnouncementsCount = unreadAnnouncements.length;
  const latestUnread = unreadAnnouncements[0];

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} />
      }
    >
      <LinearGradient
        colors={['#151d31', '#1e2a44']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.attCard}
      >
        <View style={styles.attTop}>
          <View style={styles.attInfo}>
            <Text style={styles.attLabel}>
              {todayLabel()}
            </Text>
            <Text style={styles.attValue}>{s.pct}%</Text>
            <Text style={styles.attSub}>
              {s.hadir} hadir dari {s.scheduled} hari kerja
            </Text>
          </View>
          <View style={[styles.attPill, { backgroundColor: colors.emerald + '22' }]}>
            <Text style={[styles.attPillText, { color: colors.emerald }]}>
              {s.pct >= 80 ? 'BAIK' : s.pct >= 60 ? 'CUKUP' : 'KURANG'}
            </Text>
          </View>
        </View>
        <View style={styles.heroBar}>
          <View style={[styles.heroBarFill, { width: `${s.pct}%` }]} />
        </View>
        <View style={styles.attRow}>
          <View style={styles.attStat}>
            <Text style={[styles.attStatVal, { color: colors.green }]}>{s.hadir}</Text>
            <Text style={styles.attStatLabel}>Hadir</Text>
          </View>
          <View style={styles.attStat}>
            <Text style={[styles.attStatVal, { color: colors.yellow }]}>{s.telat}</Text>
            <Text style={styles.attStatLabel}>Telat</Text>
          </View>
          <View style={styles.attStat}>
            <Text style={[styles.attStatVal, { color: colors.red }]}>{s.alpha}</Text>
            <Text style={styles.attStatLabel}>Alpha</Text>
          </View>
          <View style={styles.attStat}>
            <Text style={[styles.attStatVal, { color: colors.purple }]}>{s.cuti}</Text>
            <Text style={styles.attStatLabel}>Izin/Sakit</Text>
          </View>
        </View>
        {kontrak && (
          <View style={styles.contractRow}>
            <View style={[styles.contractIcon, { backgroundColor: kontrak.color + '22' }]}>
              <MaterialIcons name="event" size={18} color={kontrak.color} />
            </View>
            <View style={styles.contractBody}>
              <Text style={styles.contractTitle}>
                Kontrak berakhir {kontrak.endFmt}
              </Text>
              <Text style={styles.contractSub}>
                {kontrak.number || 'Kontrak aktif'}
              </Text>
            </View>
            <View style={[styles.contractBadge, { backgroundColor: kontrak.color + '22' }]}>
              <Text style={[styles.contractBadgeText, { color: kontrak.color }]}>
                {kontrak.daysLeft} hari
              </Text>
            </View>
          </View>
        )}
      </LinearGradient>

      {!restricted && unreadAnnouncementsCount > 0 && (
        <TouchableOpacity
          style={styles.announcementCard}
          onPress={onOpenPengumuman}
          activeOpacity={0.85}
        >
          <View style={styles.announcementLeft}>
            <View style={styles.announcementIconBg}>
              <MaterialIcons name="campaign" size={22} color="#fff" />
            </View>
            <View style={styles.announcementBody}>
              <View style={styles.announcementHeaderRow}>
                <Text style={styles.announcementCardTitle}>Pengumuman Baru</Text>
                <View style={styles.unreadCountBadge}>
                  <Text style={styles.unreadCountBadgeText}>
                    {unreadAnnouncementsCount} Belum Dibaca
                  </Text>
                </View>
              </View>
              <Text style={styles.announcementCardSub} numberOfLines={1}>
                {latestUnread?.title || 'Ada pengumuman resmi yang belum Anda baca.'}
              </Text>
            </View>
          </View>
          <MaterialIcons name="chevron-right" size={22} color="rgba(255,255,255,0.7)" />
        </TouchableOpacity>
      )}

      <Text style={styles.sectionHead}>Menu Cepat</Text>
      <View
        style={styles.quickCard}
        onLayout={(e) => {
          const w = e.nativeEvent.layout.width - 2;
          if (Math.abs(w - pageW) > 1) setPageW(w);
        }}
      >
        <ScrollView
          ref={moreRef}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) =>
            setPage(Math.round(e.nativeEvent.contentOffset.x / Math.max(pageW, 1)))
          }
        >
          <View style={[styles.quickPage, { width: pageW || '100%' }]}>
            <QuickCircle
              label="Absensi"
              value={s.hadir}
              icon="event-available"
              color={colors.emerald}
              onPress={onOpenAttendance}
            />
            {htAvailable ? (
              <QuickCircle
                label="HT"
                icon="radio"
                color={colors.accentLight}
                onPress={onOpenHT}
              />
            ) : null}
            <QuickCircle
              label="Jadwal Shift"
              icon="schedule"
              color={colors.yellow}
              onPress={onOpenShift}
            />
            {!restricted ? (
              <QuickCircle
                label="Slip Gaji"
                icon="receipt-long"
                color={colors.green}
                onPress={onOpenPayroll}
              />
            ) : null}
            {!restricted ? (
              <QuickCircle
                label="Cuti"
                value={pendingLeaves.length}
                icon="flight-takeoff"
                color={colors.accentLight}
                onPress={onOpenLeave}
              />
            ) : null}
            <QuickCircle
              label="Performa"
              icon="emoji-events"
              color={colors.yellow}
              onPress={onOpenPerformance}
            />
            <QuickCircle
              label="Profil"
              icon="person"
              color={colors.indigo}
              onPress={() => onNavigate && onNavigate('profile')}
            />
            <QuickCircle
              label="Chat"
              icon="forum"
              color={colors.emerald}
              onPress={() => onNavigate && onNavigate('chat')}
            />
            <QuickCircle
              label="Curhat"
              icon="groups"
              color={colors.purple}
              onPress={() => onNavigate && onNavigate('curhat')}
            />
          </View>
          {!restricted ? (
            <View style={[styles.quickPage, { width: pageW || '100%' }]}>
              <QuickCircle
                label="Pengumuman"
                value={unreadAnnouncementsCount}
                icon="campaign"
                color={colors.red}
                onPress={onOpenPengumuman}
              />
              <QuickCircle
                label="Asset"
                icon="inventory-2"
                color={colors.accentLight}
                onPress={onOpenAsset}
              />
              <QuickCircle
                label="Poin"
                icon="stars"
                color={colors.yellow}
                onPress={onOpenPoin}
              />
              <QuickCircle
                label="Tagihan"
                icon="receipt"
                color={colors.red}
                onPress={onOpenTagihan}
              />
              <QuickCircle
                label="KPI"
                icon="track-changes"
                color={colors.emerald}
                onPress={onOpenKPI}
              />
              <QuickCircle
                label="Surat SP"
                value={unreadSpCount}
                icon="gavel"
                color={colors.red}
                onPress={onOpenWarning}
              />
              <QuickCircle
                label="Kontrak"
                icon="description"
                color={colors.purple}
                onPress={onOpenContract}
              />
            </View>
          ) : null}
        </ScrollView>
      </View>

      {!restricted ? (
        <View style={styles.dots}>
          <View style={[styles.dot, page === 0 && styles.dotActive]} />
          <View style={[styles.dot, page === 1 && styles.dotActive]} />
        </View>
      ) : null}

      {isHr ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text style={styles.sectionHead}>Menu HR</Text>
            <TouchableOpacity onPress={() => onOpenHr && onOpenHr('home')}>
              <Text style={{ color: colors.accentLight, fontSize: 12, fontWeight: '600' }}>Semua ›</Text>
            </TouchableOpacity>
          </View>
          <View style={[styles.quickCard, styles.quickPage]}>
            {HR_MENU.map((m) => (
              <QuickCircle
                key={m.key}
                label={m.label}
                value={m.badge && hrStats ? hrStats[m.badge] : 0}
                icon={m.icon}
                color={m.color}
                onPress={() => onOpenHr && onOpenHr(m.key)}
              />
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  contractIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contractBody: {
    flex: 1,
    gap: 2,
  },
  contractTitle: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '700',
  },
  contractBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 999,
  },
  contractBadgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  contractSub: {
    color: colors.muted,
    fontSize: 11,
  },
  contractRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 12,
  },
  sectionHead: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginTop: 8,
  },
  attCard: {
    borderRadius: 20,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  attTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  attInfo: {
    flex: 1,
  },
  attLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },
  attValue: {
    color: colors.text,
    fontSize: 34,
    fontWeight: 'bold',
  },
  attSub: {
    color: colors.muted,
    fontSize: 12,
  },
  attPill: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  attPillText: {
    fontSize: 11,
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  heroBar: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.cardAlt,
    overflow: 'hidden',
  },
  heroBarFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.emerald,
  },
  attRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 4,
  },
  attStat: {
    flex: 1,
    backgroundColor: colors.cardAlt,
    borderRadius: 12,
    padding: 10,
    alignItems: 'center',
    gap: 2,
  },
  attStatVal: {
    fontWeight: 'bold',
    fontSize: 18,
  },
  attStatLabel: {
    color: colors.muted,
    fontSize: 10,
  },
  shortcuts: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  announcementCard: {
    backgroundColor: '#881337',
    borderRadius: 18,
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#f43f5e',
  },
  announcementLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  announcementIconBg: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  announcementBody: {
    flex: 1,
    gap: 2,
  },
  announcementHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  announcementCardTitle: {
    color: '#ffffff',
    fontSize: 13.5,
    fontWeight: 'bold',
  },
  unreadCountBadge: {
    backgroundColor: '#fff1f2',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  unreadCountBadgeText: {
    color: '#be123c',
    fontSize: 9.5,
    fontWeight: '800',
  },
  announcementCardSub: {
    color: '#fecdd3',
    fontSize: 11.5,
  },
  quickCard: {
    backgroundColor: colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  quickPage: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    padding: 16,
    paddingBottom: 14,
    rowGap: 14,
    columnGap: 0,
  },
  dots: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
    marginTop: -4,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
  },
  dotActive: {
    backgroundColor: colors.accentLight,
    width: 18,
  },
  quickItem: {
    width: '25%',
    alignItems: 'center',
    gap: 8,
  },
  quickIcon: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickBadge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  quickBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: 'bold',
  },
  quickLabel: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 11,
    textAlign: 'center',
  },
});
