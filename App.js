import { useCallback, useEffect, useRef, useState } from 'react';
import * as ScreenOrientation from 'expo-screen-orientation';
import {
  Alert,
  BackHandler,
  Image,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import LoginScreen from './src/screens/LoginScreen';
import DashboardScreen from './src/screens/DashboardScreen';
import AttendanceScreen from './src/screens/AttendanceScreen';
import AbsenScreen from './src/screens/AbsenScreen';
import ShiftScreen from './src/screens/ShiftScreen';
import PayrollScreen from './src/screens/PayrollScreen';
import LeaveScreen from './src/screens/LeaveScreen';
import ChatScreen from './src/screens/ChatScreen';
import CurhatScreen from './src/screens/CurhatScreen';
import HtScreen from './src/screens/HtScreen';
import PerformanceScreen from './src/screens/PerformanceScreen';
import NotificationsScreen from './src/screens/NotificationsScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import PlaceholderScreen from './src/screens/PlaceholderScreen';
import PoinScreen from './src/screens/PoinScreen';
import PengumumanScreen from './src/screens/PengumumanScreen';
import WarningLetterScreen from './src/screens/WarningLetterScreen';
import ChangePasswordScreen from './src/screens/ChangePasswordScreen';
import ContractScreen from './src/screens/ContractScreen';
import HrScreen from './src/screens/HrScreen';
import { canAccessHrMenu, isPklOrMagang } from './src/mobileApi';
import { BASE, logout, getPage, loadCookieJar, setUnauthorizedCallback, hasStoredSession } from './src/api';
import { apiLogout } from './src/attendanceApi';
import { colors } from './src/theme';
import { computeNotifications, unreadCounts } from './src/notifications';
import { loadLastSeen, saveLastSeen } from './src/notifStore';
import { requestNotifPermission, syncReminders, presentChatNotification } from './src/notifService';
import { safeNotif } from './src/notifCompat';
import { openLastDownload } from './src/payrollPdf';
import { getCachedPage, saveCachedPage, clearPageCache } from './src/pageCache';
import { initSilentPing, setAuthHeaders, registerFcmTokenToServer } from './src/services/silentPing';
import { initHtService, disconnectHt, subscribeHt } from './src/services/htManager';
import { getNotificationsSummary } from './src/chatApi';
import ErrorBoundary from './src/ErrorBoundary';

const TABS = [
  { key: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
  { key: 'chat', label: 'Chat', icon: 'forum' },
  { key: 'absen', label: 'Absen', icon: 'fingerprint', main: true },
  { key: 'curhat', label: 'Curhat', icon: 'groups' },
  { key: 'profile', label: 'Profil', icon: 'person' },
];

// Menu khusus role PKL / Magang: Absensi, HT, Jadwal Shift, Performa, Profil, Chat, Curhat.
const PKL_ALLOWED_SUBSCREENS = ['attendance', 'shift', 'performance', 'ht', 'changepass'];
const PKL_BLOCKED_NOTIF_TYPES = [
  'OFFICIAL_ANNOUNCEMENT',
  'HR_LEAVE',
  'HR_SHIFT_EXCHANGE',
  'CONTRACT_SIGN',
  'LEAVE_STATUS',
  'WARNING_LETTER',
];

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <Main />
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

function Main() {
  const insets = useSafeAreaInsets();
  const [user, setUser] = useState(null);
  const [tab, setTab] = useState('dashboard');
  const [subScreen, setSubScreen] = useState(null);
  const [dashData, setDashData] = useState(null);
  const [profile, setProfile] = useState(null);
  const [posts, setPosts] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [lastSeen, setLastSeen] = useState(null);
  const [chatTarget, setChatTarget] = useState(null);
  const [curhatTarget, setCurhatTarget] = useState(null);
  const [warningTarget, setWarningTarget] = useState(null);
  const [hrView, setHrView] = useState('home');
  const [inChatRoom, setInChatRoom] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [htTalkers, setHtTalkers] = useState([]);
  const pollRef = useRef(null);
  const tabRef = useRef(tab);
  const subScreenRef = useRef(subScreen);
  const chatLoadedRef = useRef(false);
  const activeChatRoomIdRef = useRef(null);
  const lastChatNotifMsgIdRef = useRef(0);
  const chatNotifBaselineReadyRef = useRef(false);
  const pklRestrictedRef = useRef(false);

  subScreenRef.current = subScreen;

  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(
      () => {}
    );
  }, []);

  useEffect(() => {
    const restricted = isPklOrMagang(user);
    pklRestrictedRef.current = restricted;
    if (restricted) {
      setSubScreen((prev) => (prev && !PKL_ALLOWED_SUBSCREENS.includes(prev) ? null : prev));
    }
  }, [user]);

  // Handle incoming push notification click (cold-start & background)
  useEffect(() => {
    let sub = null;
    safeNotif(async (mod) => {
      const handleData = (data) => {
        if (!data) return;
        if (pklRestrictedRef.current && PKL_BLOCKED_NOTIF_TYPES.includes(data.action || data.type)) {
          return;
        }
        if (data.action === 'ATTENDANCE_CHECKOUT_REMINDER' || data.type === 'attendance') {
          setSubScreen('attendance');
        } else if (data.action === 'OFFICIAL_ANNOUNCEMENT' || data.type === 'OFFICIAL_ANNOUNCEMENT') {
          setSubScreen('pengumuman');
        } else if (data.action === 'HR_LEAVE' || data.type === 'HR_LEAVE') {
          setHrView('leaves');
          setSubScreen('hr');
        } else if (data.action === 'HR_SHIFT_EXCHANGE' || data.type === 'HR_SHIFT_EXCHANGE') {
          setHrView('shifts');
          setSubScreen('hr');
        } else if (data.action === 'CONTRACT_SIGN' || data.type === 'CONTRACT_SIGN') {
          setSubScreen('contract');
        } else if (data.action === 'LEAVE_STATUS' || data.type === 'LEAVE_STATUS') {
          setSubScreen('leave');
        } else if (data.action === 'SHIFT_EXCHANGE_STATUS' || data.type === 'SHIFT_EXCHANGE_STATUS') {
          setSubScreen('shift');
        } else if (data.action === 'WARNING_LETTER' || data.type === 'WARNING_LETTER') {
          setWarningTarget(data.warning_letter_id || null);
          setSubScreen('warning');
        } else if (data.action === 'CHAT_MESSAGE' || data.type === 'CHAT_MESSAGE') {
          const mid = parseInt(data.message_id, 10) || 0;
          if (mid > lastChatNotifMsgIdRef.current) lastChatNotifMsgIdRef.current = mid;
          const roomId = data.room_id ? parseInt(data.room_id, 10) : null;
          const senderId = data.sender_id ? parseInt(data.sender_id, 10) : null;
          setChatTarget({ roomId, senderId });
          setCurhatTarget(null);
          setSubScreen(null);
          setTab('chat');
        } else if (data.action === 'CURHAT_NEW' || data.action === 'CURHAT_COMMENT' || data.type === 'curhat') {
          if (data.post_id) setCurhatTarget(parseInt(data.post_id, 10));
          setChatTarget(null);
          setSubScreen(null);
          setTab('curhat');
        }
      };

      // 1. Cold-start check
      try {
        const lastResp = await mod.getLastNotificationResponseAsync?.();
        if (lastResp?.notification?.request?.content?.data) {
          handleData(lastResp.notification.request.content.data);
        }
      } catch (e) {}

      // 2. Background click listener
      try {
        sub = mod.addNotificationResponseReceivedListener?.((response) => {
          handleData(response?.notification?.request?.content?.data);
        });
      } catch (e) {}
    });

    return () => {
      if (sub && typeof sub.remove === 'function') {
        sub.remove();
      }
    };
  }, []);

  const handleActiveRoomIdChange = useCallback((id) => {
    activeChatRoomIdRef.current = id || null;
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      const props = await getPage('/dashboard');
      setDashData(props);
      saveCachedPage('/dashboard', props);
    } catch (e) {
      // dashboard screen punya error state sendiri
    }
  }, []);

  const loadProfile = useCallback(async () => {
    try {
      const props = await getPage('/profile');
      setProfile(props);
      saveCachedPage('/profile', props);
    } catch (e) {
      // ignore
    }
  }, []);

  const loadSocial = useCallback(async () => {
    try {
      const props = await getPage('/social-feed');
      setPosts((props.posts && props.posts.data) || []);
      saveCachedPage('/social-feed', props);
    } catch (e) {
      // ignore
    }
  }, []);

  const loadChat = useCallback(async () => {
    try {
      const props = await getPage('/chat');
      setRooms(props.rooms || []);
      saveCachedPage('/chat', props);
    } catch (e) {
      // ignore
    }
  }, []);

  const handleLogout = useCallback(async (forced = false) => {
    try {
      await logout();
    } catch (e) {
      // tetap lanjut keluar
    }
    // Also drop the attendance (Sanctum) token so the next person on this phone can't punch as us
    try {
      await apiLogout();
    } catch (e) {
      // ignore
    }
    clearPageCache();
    disconnectHt();
    setUser(null);
    setDashData(null);
    setProfile(null);
    setPosts([]);
    setRooms([]);
    setTab('dashboard');
    chatLoadedRef.current = false;
    activeChatRoomIdRef.current = null;
    lastChatNotifMsgIdRef.current = 0;
    chatNotifBaselineReadyRef.current = false;
    if (forced) {
      Alert.alert('Sesi Dihentikan', 'Sesi login Anda di GGC Work telah dihentikan oleh Administrator. Silakan login kembali.');
    }
  }, []);

  useEffect(() => {
    (async () => {
      const [s] = await Promise.all([loadLastSeen(), loadCookieJar()]);
      setLastSeen(s);
      // Restore session dari persisted cookies. Gangguan jaringan saat app dibuka
      // TIDAK boleh dianggap logout: coba ulang, lalu pakai data cache bila offline.
      let restored = false;
      let lastErr = null;
      for (let attempt = 0; attempt < 3 && !restored; attempt++) {
        try {
          const props = await getPage('/dashboard');
          if (props && props.auth?.user) {
            setUser(props.auth.user);
            setAuthHeaders({ 'X-Inertia': 'true' });
            setDashData(props);
            saveCachedPage('/dashboard', props);
            // Load data lain di background
            getPage('/profile').then((p) => { setProfile(p); saveCachedPage('/profile', p); }).catch(() => {});
            getPage('/social-feed').then((p) => { if (p?.posts?.data) setPosts(p.posts.data); saveCachedPage('/social-feed', p); }).catch(() => {});
            getPage('/chat').then((p) => { setRooms(p.rooms || []); saveCachedPage('/chat', p); }).catch(() => {});
          }
          restored = true;
        } catch (e) {
          lastErr = e;
          if (e?.unauthorized) break; // sesi benar-benar habis -> tampilkan login
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      if (!restored && lastErr && !lastErr.unauthorized && hasStoredSession()) {
        const cached = await getCachedPage('/dashboard');
        if (cached?.auth?.user) {
          setUser(cached.auth.user);
          setAuthHeaders({ 'X-Inertia': 'true' });
          setDashData(cached);
        }
      }
      setInitializing(false);

      // Cold-start: check if user tapped notification while app was killed
      safeNotif((mod) => mod.getLastNotificationResponseAsync().then((resp) => {
        const d = resp?.notification?.request?.content?.data;
        if (d?.action === 'FORCE_LOGOUT' || d?.type === 'FORCE_LOGOUT') {
          handleLogout(true);
        } else if (d?.action === 'OPEN_DOWNLOAD') {
          openLastDownload();
        }
      })).catch(() => {});
    })();
  }, [handleLogout]);


  useEffect(() => {
    setUnauthorizedCallback(() => handleLogout(true));
  }, [handleLogout]);

  // Android back button: go back or exit
  useEffect(() => {
    const onBackPress = () => {
      if (subScreenRef.current) {
        setSubScreen(null);
        return true;
      }
      if (tab !== 'dashboard') {
        setTab('dashboard');
        return true;
      }
      return false;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [tab]);

  const [fastNotifSummary, setFastNotifSummary] = useState(null);

  const pollFastNotifs = useCallback(async () => {
    try {
      const res = await getNotificationsSummary();
      if (res.success && res.data) {
        setFastNotifSummary(res.data);
        const unreadChat = res.data.latest_unread_chat;
        const latestId = unreadChat ? parseInt(unreadChat.message_id, 10) || 0 : 0;
        if (!chatNotifBaselineReadyRef.current) {
          chatNotifBaselineReadyRef.current = true;
          lastChatNotifMsgIdRef.current = Math.max(lastChatNotifMsgIdRef.current, latestId);
        } else if (latestId > lastChatNotifMsgIdRef.current) {
          lastChatNotifMsgIdRef.current = latestId;
          const roomId = unreadChat.room_id ? parseInt(unreadChat.room_id, 10) : null;
          if (!activeChatRoomIdRef.current || activeChatRoomIdRef.current !== roomId) {
            presentChatNotification({
              messageId: latestId,
              roomId,
              senderId: unreadChat.sender_id ? parseInt(unreadChat.sender_id, 10) : null,
              senderName: unreadChat.sender_name,
              content: unreadChat.content,
              type: unreadChat.type,
            });
          }
        }
      }
    } catch (e) {}
  }, []);

  useEffect(() => {
    if (user) {
      // 1) Tampilkan data dari cache dulu supaya dashboard instan.
      getCachedPage('/dashboard').then((d) => d && setDashData(d));
      getCachedPage('/profile').then((p) => p && setProfile(p));
      getCachedPage('/social-feed').then((s) => {
        if (s && s.posts && s.posts.data) setPosts(s.posts.data);
      });
      // 2) Fetch fresh di background.
      loadDashboard();
      loadProfile();
      loadSocial();
      pollFastNotifs();
      tabRef.current = tab;
      pollRef.current = setInterval(() => {
        loadSocial();
        pollFastNotifs();
        if (tabRef.current === 'chat' || tabRef.current === 'curhat') loadChat();
      }, 10000);
    }
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [user, loadDashboard, loadProfile, loadSocial, loadChat, pollFastNotifs]);

  tabRef.current = tab;

  // Lazy-load chat saat tab Chat/Curhat pertama kali dibuka.
  useEffect(() => {
    if (user && (tab === 'chat' || tab === 'curhat')) {
      chatLoadedRef.current = true;
      loadChat();
    }
  }, [user, tab, loadChat]);

  useEffect(() => {
    if (user) {
      initHtService(user).catch(() => {});
      initSilentPing(user.id).catch(() => {});
      registerFcmTokenToServer(user.id).catch(() => {});
    } else {
      disconnectHt();
    }
  }, [user]);

  useEffect(() => {
    if (user && dashData) {
      requestNotifPermission().then((granted) => {
        if (granted) {
          syncReminders({
            dashboard: dashData,
            profile,
            attendanceToday: dashData?.today,
            shift: dashData?.today?.shift || dashData?.shift,
          });
        }
      });
    }
  }, [user, dashData, profile]);

  useEffect(() => {
    if (!user) {
      setHtTalkers([]);
      return;
    }
    const unsub = subscribeHt((st) => {
      setHtTalkers(st.talkers || []);
    });
    return () => unsub();
  }, [user]);

  // Foreground notification vibration & force logout listener
  useEffect(() => {
    let sub = null;
    safeNotif((mod) => {
      sub = mod.addNotificationReceivedListener((notification) => {
        const data = notification?.request?.content?.data;
        if (data?.action === 'FORCE_LOGOUT' || data?.type === 'FORCE_LOGOUT') {
          handleLogout(true);
          return;
        }
        if (data?.action === 'PING_LOCATION' || data?.type === 'PING_LOCATION') return;
        if (data?.action === 'CHAT_MESSAGE' || data?.type === 'CHAT_MESSAGE') {
          const mid = parseInt(data?.message_id, 10) || 0;
          if (mid > lastChatNotifMsgIdRef.current) lastChatNotifMsgIdRef.current = mid;
          return;
        }
        try {
          Vibration.vibrate([0, 300, 150, 300]);
        } catch (e) {}
      });
    });
    return () => {
      if (sub?.remove) sub.remove();
    };
  }, [handleLogout]);

  // Handle notification tap: navigate to chat / announcement / checkout / downloads
  useEffect(() => {
    if (!user) return;
    let subUnsub = null;
    safeNotif((mod) => {
      const sub = mod.addNotificationResponseReceivedListener((response) => {
        const data = response?.notification?.request?.content?.data;
        if (data?.action === 'FORCE_LOGOUT' || data?.type === 'FORCE_LOGOUT') {
          handleLogout(true);
          return;
        }
        if (data?.action === 'CHAT_MESSAGE' || data?.type === 'CHAT_MESSAGE') {
          const mid = parseInt(data.message_id, 10) || 0;
          if (mid > lastChatNotifMsgIdRef.current) lastChatNotifMsgIdRef.current = mid;
          const roomId = data.room_id ? parseInt(data.room_id, 10) : null;
          const senderId = data.sender_id ? parseInt(data.sender_id, 10) : null;
          setChatTarget({ roomId, senderId });
          setCurhatTarget(null);
          setSubScreen(null);
          setTab('chat');
        }
        if (data?.action === 'CURHAT_NEW' || data?.action === 'CURHAT_COMMENT' || data?.type === 'curhat') {
          const postId = parseInt(data.post_id, 10) || null;
          setCurhatTarget(postId);
          setChatTarget(null);
          setSubScreen(null);
          setTab('curhat');
        }
        if (data?.action === 'HT_NEW' || data?.type === 'ht') {
          setCurhatTarget(null);
          setChatTarget(null);
          setTab('dashboard');
          setSubScreen('ht');
        }
        if (data?.action === 'OFFICIAL_ANNOUNCEMENT' || data?.type === 'OFFICIAL_ANNOUNCEMENT' || data?.type === 'announcement') {
          setSubScreen('pengumuman');
          setTab('dashboard');
        }
        if (data?.action === 'WARNING_LETTER' || data?.type === 'WARNING_LETTER') {
          setWarningTarget(data.warning_letter_id || null);
          setTab('dashboard');
          setSubScreen('warning');
        }
        if (data?.action === 'CHECKOUT' || data?.type === 'checkout' || data?.action === 'ATTENDANCE_CHECKOUT_REMINDER' || data?.action === 'ATTENDANCE_CHECKIN_REMINDER' || data?.type === 'checkin' || data?.type === 'attendance') {
          setSubScreen(null);
          setTab('absen');
        }
        if (data?.action === 'OPEN_DOWNLOAD') {
          openLastDownload();
        }
      });
      subUnsub = () => sub.remove();
    });
    return () => { if (subUnsub) subUnsub(); };
  }, [user, handleLogout]);

  // Badge sync: update OS badge count dari unread
  useEffect(() => {
    if (!user) return;
    const uc = unreadCounts({ posts, rooms, lastSeen, myId: user.id });
    const total = uc.chat + uc.curhat;
    safeNotif((mod) => mod.setBadgeCountAsync(total)).catch(() => {});
  }, [user, rooms, posts, lastSeen]);

  const markAllNotifSeen = useCallback((ids) => {
    if (!ids || !ids.length) return;
    setLastSeen((prev) => {
      const seen = new Set(prev?.seen || []);
      ids.forEach((id) => seen.add(id));
      const next = { ...(prev || {}), seen: [...seen] };
      saveLastSeen(next);
      return next;
    });
  }, []);

  if (initializing) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.muted, fontSize: 14 }}>Memuat...</Text>
      </View>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        onLogin={(props) => {
          setUser(props.auth?.user || {});
          setDashData(props);
        }}
      />
    );
  }

  const pklRestricted = isPklOrMagang(user);
  const headerAvatar = user?.avatar
    ? (/^https?:\/\//i.test(user.avatar)
        ? user.avatar
        : `${BASE}${String(user.avatar).startsWith('/') ? '' : '/'}${user.avatar}`)
    : null;

  const hour = new Date().getHours();
  const notifList = dashData
    ? computeNotifications({
        dashboard: dashData,
        profile,
        posts,
        rooms,
        lastSeen,
        myId: user?.id,
      })
    : [];
  const seenSet = new Set(lastSeen?.seen || []);
  const notifCount = notifList.filter((n) => !seenSet.has(n.id)).length;
  const unread = unreadCounts({ posts, rooms, lastSeen, myId: user?.id });
  const chatBadgeCount =
    typeof fastNotifSummary?.chat_unread === 'number'
      ? fastNotifSummary.chat_unread
      : unread.chat;
  const tabBadge = { chat: chatBadgeCount, curhat: unread.curhat };
  const greeting =
    hour < 11 ? 'Selamat pagi' : hour < 15 ? 'Selamat siang' : hour < 19 ? 'Selamat sore' : 'Selamat malam';
  const initials = (user.fullname || user.name || 'G')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  const markCurhatRead = () => {
    if (!posts.length) return;
    const maxId = Math.max(...posts.map((p) => p.id || 0));
    setLastSeen((prev) => {
      const next = { ...(prev || {}), curhatId: maxId };
      saveLastSeen(next);
      return next;
    });
  };

  const markChatRead = (roomId, updatedAt) => {
    setLastSeen((prev) => {
      const next = {
        ...(prev || {}),
        chat: { ...(prev?.chat || {}), [roomId]: updatedAt },
      };
      saveLastSeen(next);
      return next;
    });
  };

  const openFromNotif = (n) => {
    if (pklRestricted && !['chat', 'curhat', 'checkout', 'performance'].includes(n.type)) {
      return;
    }
    if (n.type === 'chat') {
      setChatTarget(n.room?.id || n.partner?.id || null);
      setCurhatTarget(null);
      setSubScreen(null);
      setTab('chat');
    } else if (n.type === 'curhat') {
      setCurhatTarget(n.post?.id || null);
      setChatTarget(null);
      setSubScreen(null);
      setTab('curhat');
    } else if (n.type === 'checkout') {
      setSubScreen(null);
      setTab('absen');
    } else if (n.type === 'announcement') {
      setSubScreen('pengumuman');
    } else if (n.type === 'contract') {
      setSubScreen(null);
      setTab('profile');
    } else if (n.type === 'performance') {
      setSubScreen('performance');
    } else {
      setSubScreen(null);
    }
  };

  const renderScreen = () => {
    const activeSub =
      pklRestricted && subScreen && !PKL_ALLOWED_SUBSCREENS.includes(subScreen)
        ? null
        : subScreen;

    if (activeSub === 'attendance') {
      return <AttendanceScreen user={user} onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'shift') {
      return <ShiftScreen user={user} onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'payroll') {
      return <PayrollScreen user={user} onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'leave') {
      return <LeaveScreen onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'performance') {
      return <PerformanceScreen onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'asset') {
      return (
        <PlaceholderScreen
          title="Asset"
          icon="inventory-2"
          description="Daftar aset perusahaan yang dipinjamkan kepadamu akan tampil di sini."
          onBack={() => setSubScreen(null)}
        />
      );
    }
    if (activeSub === 'poin') {
      return (
        <PoinScreen
          onBack={() => setSubScreen(null)}
        />
      );
    }
    if (activeSub === 'tagihan') {
      return (
        <PlaceholderScreen
          title="Tagihan"
          icon="receipt"
          description="Rincian tagihan utang perusahaan yang dipotong dari gaji akan tampil di sini."
          onBack={() => setSubScreen(null)}
        />
      );
    }
    if (activeSub === 'kpi') {
      return (
        <PlaceholderScreen
          title="KPI"
          icon="track-changes"
          description="Penilaian kinerja berdasarkan pekerjaanmu akan tampil di sini."
          onBack={() => setSubScreen(null)}
        />
      );
    }
    if (activeSub === 'notifications') {
      return (
        <NotificationsScreen
          dashboard={dashData}
          profile={profile}
          posts={posts}
          rooms={rooms}
          lastSeen={lastSeen}
          myId={user?.id}
          onMarkAllSeen={markAllNotifSeen}
          onOpen={openFromNotif}
          onRefresh={() => Promise.all([loadDashboard(), loadProfile(), loadSocial(), loadChat()])}
        />
      );
    }
    if (activeSub === 'changepass') {
      return (
        <ChangePasswordScreen
          fromProfile
          onDone={() => setSubScreen(null)}
          onBack={() => setSubScreen(null)}
        />
      );
    }
    if (activeSub === 'contract') {
      return <ContractScreen onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'hr' && canAccessHrMenu(user)) {
      return <HrScreen key={hrView} initialView={hrView} onBack={() => { setHrView('home'); setSubScreen(null); }} />;
    }
    if (activeSub === 'warning') {
      return (
        <WarningLetterScreen
          user={user}
          initialLetterId={warningTarget}
          onBack={() => {
            setWarningTarget(null);
            setSubScreen(null);
          }}
        />
      );
    }
    if (activeSub === 'pengumuman') {
      return <PengumumanScreen onBack={() => setSubScreen(null)} />;
    }
    if (activeSub === 'ht') {
      return <HtScreen user={user} onBack={() => setSubScreen(null)} />;
    }
    switch (tab) {
      case 'absen':
        return <AbsenScreen onLoggedOut={handleLogout} />;
      case 'chat':
        return (
          <ChatScreen
            user={user}
            target={chatTarget}
            lastSeen={lastSeen}
            onTargetConsumed={() => setChatTarget(null)}
            onMarkRead={markChatRead}
            onActiveRoomChange={setInChatRoom}
            onActiveRoomIdChange={handleActiveRoomIdChange}
          />
        );
      case 'curhat':
        return (
          <CurhatScreen
            user={user}
            target={curhatTarget}
            onTargetConsumed={() => setCurhatTarget(null)}
            onMarkRead={markCurhatRead}
          />
        );
      case 'ht':
        return <HtScreen user={user} />;
      case 'profile':
        return (
          <ProfileScreen
            user={user}
            onChangePassword={() => setSubScreen('changepass')}
            onOpenContract={pklRestricted ? undefined : () => setSubScreen('contract')}
            onAvatarUpdated={(url) => setUser((prev) => (prev ? { ...prev, avatar: url } : prev))}
            onLogout={handleLogout}
          />
        );
      default:
        return (
          <DashboardScreen
            user={user}
            initial={dashData}
            onNavigate={setTab}
            onOpenAttendance={() => setSubScreen('attendance')}
            onOpenShift={() => setSubScreen('shift')}
            onOpenPayroll={() => setSubScreen('payroll')}
            onOpenLeave={() => setSubScreen('leave')}
            onOpenPerformance={() => setSubScreen('performance')}
            onOpenAsset={() => setSubScreen('asset')}
            onOpenPoin={() => setSubScreen('poin')}
            onOpenTagihan={() => setSubScreen('tagihan')}
            onOpenKPI={() => setSubScreen('kpi')}
            onOpenPengumuman={() => setSubScreen('pengumuman')}
            onOpenHT={() => setSubScreen('ht')}
            onOpenWarning={() => setSubScreen('warning')}
            onOpenContract={pklRestricted ? undefined : () => setSubScreen('contract')}
            onOpenHr={(v) => { if (!canAccessHrMenu(user)) return; setHrView(v || 'home'); setSubScreen('hr'); }}
          />
        );
    }
  };

  const screen = renderScreen();

  const navigateTab = (key) => {
    setSubScreen(null);
    setTab(key);
    if (key !== 'chat') setInChatRoom(false);
  };

  const hideMainChrome = tab === 'chat' && inChatRoom;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right']}>
      {!hideMainChrome ? (
        <LinearGradient
          colors={['#1e3a8a', '#312e81', '#1e1b4b']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.header, { paddingTop: insets.top + 12 }]}
        >
          <View style={styles.headerGlow} />
          <View style={styles.headerRow}>
            <View style={styles.avatarWrap}>
              <LinearGradient
                colors={[colors.accentLight, colors.accent]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.avatar}
              >
                {headerAvatar ? (
                  <Image source={{ uri: headerAvatar }} style={styles.headerAvatarImg} />
                ) : (
                  <Text style={styles.avatarText}>{initials}</Text>
                )}
              </LinearGradient>
            </View>
            <View style={styles.headerText}>
              <Text style={styles.headerGreeting}>{greeting},</Text>
              <Text style={styles.headerName} numberOfLines={1}>
                {user.fullname || user.name || 'HR'}
              </Text>
              <View style={styles.roleChip}>
                <MaterialIcons name="work-outline" size={12} color={colors.accentLight} />
                <Text style={styles.headerRole} numberOfLines={1}>
                  {[
                    user?.division?.name || user?.division,
                    user?.sub_division?.name || user?.sub_division,
                    user?.position?.name || user?.position,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'KARYAWAN'}
                </Text>
              </View>
            </View>
            {!pklRestricted ? (
              <TouchableOpacity
                style={styles.notifBtn}
                onPress={() => setSubScreen('notifications')}
                activeOpacity={0.7}
              >
                <MaterialIcons name="notifications" size={20} color="#e0e7ff" />
                {notifCount > 0 ? (
                  <View style={styles.notifBadge}>
                    <Text style={styles.notifBadgeText}>
                      {notifCount > 9 ? '9+' : notifCount}
                    </Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ) : null}
          </View>
        </LinearGradient>
      ) : null}

      {htTalkers.length > 0 && subScreen !== 'ht' && tab !== 'ht' ? (
        <TouchableOpacity
          style={styles.htLiveBanner}
          activeOpacity={0.85}
          onPress={() => setSubScreen('ht')}
        >
          <View style={styles.htLivePulse} />
          <MaterialIcons name="radio" size={16} color="#ffffff" />
          <Text style={styles.htLiveText} numberOfLines={1}>
            {htTalkers.map((t) => t.fullname || 'Seseorang').join(', ')} sedang bicara di HT...
          </Text>
          <Text style={styles.htLiveAction}>Buka HT ›</Text>
        </TouchableOpacity>
      ) : null}

      <View style={styles.body}>{screen}</View>

      {!hideMainChrome ? (
        <View style={[styles.tabbar, { paddingBottom: insets.bottom + 6 }]}>
          {TABS.map((t) => {
            const active = tab === t.key;
            if (t.main) {
              return (
                <TouchableOpacity
                  key={t.key}
                  style={styles.tabMainWrap}
                  onPress={() => navigateTab(t.key)}
                  activeOpacity={0.8}
                >
                  <View
                    style={[
                      styles.tabMainBtn,
                      active && styles.tabMainBtnActive,
                    ]}
                  >
                    <MaterialIcons
                      name={t.icon}
                      size={30}
                      color={active ? '#fff' : colors.accentLight}
                    />
                  </View>
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            }
            return (
              <TouchableOpacity
                key={t.key}
                style={styles.tab}
                onPress={() => navigateTab(t.key)}
                activeOpacity={0.7}
              >
                <View style={[styles.tabIconWrap, active && styles.tabIconActive]}>
                  <MaterialIcons
                    name={t.icon}
                    size={22}
                    color={active ? colors.accent : colors.muted}
                  />
                  {tabBadge[t.key] > 0 ? (
                    <View style={styles.tabBadge}>
                      <Text style={styles.tabBadgeText}>
                        {tabBadge[t.key] > 9 ? '9+' : tabBadge[t.key]}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    overflow: 'hidden',
  },
  headerGlow: {
    position: 'absolute',
    top: -60,
    right: -40,
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: 'rgba(96,165,250,0.18)',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  notifBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifBadge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 999,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  notifBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: 'bold',
  },
  avatarWrap: {
    shadowColor: colors.accentLight,
    shadowOpacity: 0.6,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.35)',
    overflow: 'hidden',
  },
  headerAvatarImg: {
    width: '100%',
    height: '100%',
    borderRadius: 26,
  },
  avatarText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 20,
  },
  headerText: {
    flex: 1,
  },
  headerGreeting: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
    fontWeight: '500',
  },
  headerName: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 18,
    marginTop: 1,
  },
  roleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 3,
  },
  headerRole: {
    color: colors.accentLight,
    fontSize: 11,
    letterSpacing: 0.3,
    fontWeight: '600',
  },
  body: {
    flex: 1,
  },
  tabbar: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingVertical: 6,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
    gap: 2,
  },
  tabMainWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    marginTop: -18,
  },
  tabMainBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.bg,
    shadowColor: colors.accent,
    shadowOpacity: 0.5,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  tabMainBtnActive: {
    backgroundColor: colors.accentLight,
  },
  tabIconWrap: {
    width: 48,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tabBadge: {
    position: 'absolute',
    top: -2,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: 999,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  tabBadgeText: {
    color: '#fff',
    fontSize: 9,
    fontWeight: 'bold',
  },
  tabIconActive: {
    backgroundColor: colors.accent + '22',
  },
  tabLabel: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: '600',
  },
  tabLabelActive: {
    color: colors.accent,
    fontWeight: '700',
  },
  htLiveBanner: {
    backgroundColor: '#dc2626',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 9,
    gap: 8,
  },
  htLivePulse: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ffffff',
  },
  htLiveText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
    flex: 1,
  },
  htLiveAction: {
    color: '#fef08a',
    fontSize: 12,
    fontWeight: '800',
  },
});
