import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  FlatList,
  Image,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  Vibration,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  deleteChatMessage,
  getChatMessages,
  getChatRooms,
  getChatUsers,
  markChatRead,
  sendChatMessage,
  startPrivateChat,
  updateChatStatus,
} from '../chatApi';
import { Loading, Error } from '../components';
import { colors } from '../theme';
import { fmtDate, fmtTime } from '../datefmt';

const BBM_ACCENT = '#0ea5e9';
const BBM_READ = '#22c55e';
const BBM_BUBBLE_MINE = '#0369a1';
const AVATAR_PALETTE = ['#2563eb', '#0891b2', '#7c3aed', '#059669', '#d97706', '#db2777'];

const fmtDateSeparator = (dt) => {
  if (!dt) return '';
  const d = new Date(dt);
  const now = new Date();
  if (!isNaN(d.getTime()) && d.toDateString() === now.toDateString()) return 'Hari Ini';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (!isNaN(d.getTime()) && d.toDateString() === yesterday.toDateString()) return 'Kemarin';
  return fmtDate(dt, { month: 'short' });
};

const initialsOf = (name) => {
  if (!name) return 'G';
  const parts = String(name).trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0][0] || 'G').toUpperCase();
};

const colorOf = (name) => {
  const s = String(name || 'G');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % AVATAR_PALETTE.length;
  return AVATAR_PALETTE[Math.abs(h)];
};

function Avatar({ name, uri, online, size = 44 }) {
  const bg = colorOf(name);
  return (
    <View style={{ position: 'relative', width: size, height: size }}>
      {uri ? (
        <Image
          source={{ uri }}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: 1.5,
            borderColor: online ? '#22c55e' : colors.border,
            backgroundColor: colors.cardAlt,
          }}
        />
      ) : (
        <View
          style={[
            styles.avatar,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              backgroundColor: bg + '33',
              borderColor: online ? '#22c55e' : bg + '66',
            },
          ]}
        >
          <Text style={[styles.avatarText, { fontSize: size * 0.36, color: '#f8fafc' }]}>
            {initialsOf(name)}
          </Text>
        </View>
      )}
      {online ? (
        <View
          style={[
            styles.onlineDot,
            {
              width: Math.max(10, Math.round(size * 0.27)),
              height: Math.max(10, Math.round(size * 0.27)),
              borderRadius: 999,
            },
          ]}
        />
      ) : null}
    </View>
  );
}

/** Lencana status pesan khas BlackBerry Messenger: Pending (jam), Sent (✓), Delivered (D), Read (R) */
function BbmStatusBadge({ item, compact = false }) {
  if (item?.is_failed) {
    return (
      <View style={[styles.bbmBadge, { backgroundColor: '#ef4444' }]}>
        <Text style={styles.bbmBadgeText}>!</Text>
      </View>
    );
  }
  if (item?.is_pending) {
    return <MaterialIcons name="schedule" size={12} color="#cbd5e1" />;
  }
  if (item?.is_read) {
    return (
      <View style={[styles.bbmBadge, { backgroundColor: BBM_READ }, compact && styles.bbmBadgeCompact]}>
        <Text style={[styles.bbmBadgeText, compact && { fontSize: 9 }]}>R</Text>
      </View>
    );
  }
  if (item?.is_delivered) {
    return (
      <View style={[styles.bbmBadge, { backgroundColor: '#38bdf8' }, compact && styles.bbmBadgeCompact]}>
        <Text style={[styles.bbmBadgeText, { color: '#082f49' }, compact && { fontSize: 9 }]}>D</Text>
      </View>
    );
  }
  return (
    <View style={[styles.bbmBadge, { backgroundColor: '#475569' }, compact && styles.bbmBadgeCompact]}>
      <Text style={[styles.bbmBadgeText, compact && { fontSize: 9 }]}>✓</Text>
    </View>
  );
}

function lastMsgPreview(lastMsg) {
  if (!lastMsg) return 'Belum ada percakapan';
  const t = lastMsg.type || 'text';
  const c = String(lastMsg.content || '').trim();
  if (t === 'ping') return '🔔 PING!!!';
  if (t === 'image') return c ? `📷 ${c}` : '📷 Foto';
  if (t === 'file') return c ? `📎 ${c}` : '📎 Lampiran';
  return c || 'Pesan';
}

export default function ChatScreen({
  user,
  onMarkRead,
  target,
  onTargetConsumed,
  onActiveRoomChange,
  onActiveRoomIdChange,
}) {
  const insets = useSafeAreaInsets();
  const [rooms, setRooms] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [meInfo, setMeInfo] = useState({
    fullname: user?.fullname || 'Saya',
    avatar: user?.avatar || null,
    chat_status: user?.chat_status || '',
  });
  const [activeTab, setActiveTab] = useState('rooms'); // 'rooms' | 'contacts'
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // BBM Personal Status Modal
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusDraft, setStatusDraft] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  // Active Chat Room State
  const [activeRoom, setActiveRoom] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [input, setInput] = useState('');
  const [draftImage, setDraftImage] = useState(null); // { uri, name, type }
  const [replyTo, setReplyTo] = useState(null);
  const [sending, setSending] = useState(false);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const [viewerUrl, setViewerUrl] = useState(null);
  const [savingImage, setSavingImage] = useState(false);

  const listRef = useRef(null);
  const pollRef = useRef(null);
  const roomPollRef = useRef(null);
  const latestMsgIdRef = useRef(0);
  const activeRoomRef = useRef(null);
  activeRoomRef.current = activeRoom;

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        setKeyboardHeight(e.endCoordinates.height);
        setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    onActiveRoomChange?.(!!activeRoom);
    onActiveRoomIdChange?.(activeRoom ? activeRoom.id : null);
  }, [activeRoom, onActiveRoomChange, onActiveRoomIdChange]);

  useEffect(() => {
    if (!activeRoom) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exitRoom();
      return true;
    });
    return () => sub.remove();
  }, [activeRoom]);

  const loadRooms = useCallback(async (showIndicator = false) => {
    if (showIndicator) setLoading(true);
    try {
      const res = await getChatRooms();
      if (res.success && Array.isArray(res.data)) {
        setRooms(res.data);
        if (res.me) setMeInfo(res.me);
        setError('');
      }
    } catch (e) {
      if (!rooms.length) setError(e.message || 'Gagal memuat pesan.');
    } finally {
      if (showIndicator) setLoading(false);
    }
  }, [rooms.length]);

  const loadContacts = useCallback(async () => {
    try {
      const res = await getChatUsers();
      if (res.success && Array.isArray(res.data)) {
        setContacts(res.data);
      }
    } catch (e) {}
  }, []);

  useEffect(() => {
    loadRooms(true);
    loadContacts();
  }, []);

  useEffect(() => {
    if (!activeRoom) {
      roomPollRef.current = setInterval(() => {
        loadRooms(false);
      }, 4500);
      return () => {
        if (roomPollRef.current) clearInterval(roomPollRef.current);
      };
    }
  }, [activeRoom, loadRooms]);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const exitRoom = () => {
    stopPolling();
    setActiveRoom(null);
    setDraftImage(null);
    setReplyTo(null);
    onActiveRoomChange?.(false);
    onActiveRoomIdChange?.(null);
    loadRooms(false);
  };

  const mergeStatusUpdates = (prevList, statusUpdates) => {
    if (!Array.isArray(statusUpdates) || !statusUpdates.length) return prevList;
    const map = {};
    statusUpdates.forEach((s) => { map[s.id] = s; });
    let changed = false;
    const next = prevList.map((m) => {
      const st = map[m.id];
      if (st && (m.is_delivered !== st.is_delivered || m.is_read !== st.is_read)) {
        changed = true;
        return { ...m, is_delivered: st.is_delivered, is_read: st.is_read, read_at: st.read_at, delivered_at: st.delivered_at };
      }
      return m;
    });
    return changed ? next : prevList;
  };

  const startPolling = (roomId) => {
    stopPolling();
    pollRef.current = setInterval(async () => {
      try {
        const afterId = latestMsgIdRef.current;
        const res = await getChatMessages(roomId, afterId);
        if (res.success && res.data) {
          const newMsgs = res.data.messages || [];
          const statusUpdates = res.data.status_updates || [];

          if (newMsgs.length > 0) {
            const incomingPing = newMsgs.some((m) => !m.is_mine && m.type === 'ping');
            if (incomingPing) {
              try { Vibration.vibrate([0, 220, 100, 220]); } catch (e) {}
            }
            setMessages((prev) => {
              const existingIds = new Set(prev.map((m) => m.id));
              const filteredNew = newMsgs.filter((m) => !existingIds.has(m.id));
              const merged = mergeStatusUpdates(prev, statusUpdates);
              if (filteredNew.length === 0) return merged;
              const combined = [...merged, ...filteredNew];
              latestMsgIdRef.current = Math.max(...combined.map((m) => (typeof m.id === 'number' ? m.id : 0)));
              return combined;
            });
            setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
          } else if (statusUpdates.length > 0) {
            setMessages((prev) => mergeStatusUpdates(prev, statusUpdates));
          }

          if (res.data.room) {
            setActiveRoom((prev) => (prev ? { ...prev, ...res.data.room } : res.data.room));
          }
        }
      } catch (e) {}
    }, 2000);
  };

  useEffect(() => () => stopPolling(), []);

  async function openRoom(room) {
    setActiveRoom(room);
    onActiveRoomChange?.(true);
    onActiveRoomIdChange?.(room.id);
    setMessages([]);
    setDraftImage(null);
    setReplyTo(null);
    setHasMore(false);
    setLoadingMessages(true);
    stopPolling();

    try {
      const res = await getChatMessages(room.id);
      if (res.success && res.data) {
        const list = res.data.messages || [];
        setMessages(list);
        setHasMore(!!res.data.has_more);
        latestMsgIdRef.current = res.data.latest_id || (list.length ? list[list.length - 1].id : 0);
        if (res.data.room) setActiveRoom(res.data.room);
        startPolling(room.id);
        markChatRead(room.id).catch(() => {});
        onMarkRead?.(room.id, new Date().toISOString());
        setTimeout(() => listRef.current?.scrollToEnd({ animated: false }), 120);
      }
    } catch (e) {
      setError(e.message || 'Gagal memuat pesan chat.');
    } finally {
      setLoadingMessages(false);
    }
  }

  async function loadOlderMessages() {
    if (!activeRoom || loadingOlder || !messages.length) return;
    const firstId = messages[0]?.id;
    if (typeof firstId !== 'number') return;
    setLoadingOlder(true);
    try {
      const res = await getChatMessages(activeRoom.id, null, firstId);
      if (res.success && res.data) {
        const older = res.data.messages || [];
        setHasMore(!!res.data.has_more);
        if (older.length) {
          setMessages((prev) => {
            const ids = new Set(prev.map((m) => m.id));
            return [...older.filter((m) => !ids.has(m.id)), ...prev];
          });
        }
      }
    } catch (e) {} finally {
      setLoadingOlder(false);
    }
  }

  async function openChatWithUser(targetUserId) {
    setLoadingMessages(true);
    try {
      const startRes = await startPrivateChat(targetUserId);
      if (startRes.success && startRes.room_id) {
        await openRoom({ id: startRes.room_id, type: 'private' });
      }
    } catch (e) {
      setError(e.message || 'Gagal memulai percakapan.');
      setLoadingMessages(false);
    }
  }

  // Handle deep-link target whenever it changes (even across multiple notifications)
  useEffect(() => {
    if (!target) return;
    if (typeof target === 'object' && target !== null) {
      if (target.roomId) {
        if (activeRoomRef.current?.id !== target.roomId) {
          openRoom({ id: target.roomId, type: 'private' });
        }
      } else if (target.senderId) {
        openChatWithUser(target.senderId);
      }
    } else if (typeof target === 'number') {
      openChatWithUser(target);
    }
    onTargetConsumed?.();
  }, [target]);

  async function pickImage(fromCamera) {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : Platform.OS === 'android'
      ? { granted: true }
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      Alert.alert('Izin diperlukan', 'Izinkan akses ' + (fromCamera ? 'kamera' : 'galeri') + ' untuk mengirim gambar.');
      return;
    }

    const opts = { mediaTypes: ['images'], quality: 0.72 };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    setDraftImage({
      uri: a.uri,
      name: a.fileName || `chat-${Date.now()}.jpg`,
      type: a.mimeType || 'image/jpeg',
    });
  }

  function openAttachMenu() {
    Alert.alert('Kirim Media', 'Pilih sumber gambar untuk dikirim:', [
      { text: '📷 Kamera', onPress: () => pickImage(true) },
      { text: '🖼️ Galeri Foto', onPress: () => pickImage(false) },
      { text: 'Batal', style: 'cancel' },
    ]);
  }

  async function sendPing() {
    if (!activeRoom || sending) return;
    try { Vibration.vibrate(90); } catch (e) {}
    const tempId = 'temp_ping_' + Date.now();
    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        chat_room_id: activeRoom.id,
        user_id: user?.id,
        sender_name: meInfo.fullname,
        content: 'PING!!!',
        type: 'ping',
        is_mine: true,
        is_pending: true,
        created_at: new Date().toISOString(),
      },
    ]);
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);

    try {
      const res = await sendChatMessage(activeRoom.id, 'PING!!!', { type: 'ping' });
      if (res.success && res.data) {
        latestMsgIdRef.current = Math.max(latestMsgIdRef.current, res.data.id);
        setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...res.data, is_mine: true } : m)));
      }
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, is_failed: true, is_pending: false } : m)));
    }
  }

  async function handleSend() {
    const content = input.trim();
    const img = draftImage;
    const reply = replyTo;
    if ((!content && !img) || sending || !activeRoom) return;

    setInput('');
    setDraftImage(null);
    setReplyTo(null);

    const tempId = 'temp_' + Date.now();
    const optimisticMsg = {
      id: tempId,
      chat_room_id: activeRoom.id,
      user_id: user?.id,
      sender_name: meInfo.fullname,
      sender_first: user?.firstname || 'Saya',
      content,
      type: img ? 'image' : 'text',
      file_url: img?.uri || null,
      reply_to: reply
        ? { id: reply.id, sender_name: reply.sender_name, content: reply.content, type: reply.type }
        : null,
      is_mine: true,
      is_delivered: false,
      is_read: false,
      created_at: new Date().toISOString(),
      is_pending: true,
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 50);

    setSending(true);
    try {
      const res = await sendChatMessage(activeRoom.id, content, {
        type: img ? 'image' : 'text',
        file: img,
        replyToId: reply?.id || null,
      });
      if (res.success && res.data) {
        const realMsg = res.data;
        latestMsgIdRef.current = Math.max(latestMsgIdRef.current, realMsg.id);
        setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...realMsg, is_mine: true } : m)));
      }
    } catch (e) {
      setMessages((prev) => prev.map((m) => (m.id === tempId ? { ...m, is_failed: true, is_pending: false } : m)));
      Alert.alert('Gagal mengirim', e.message || 'Periksa koneksi internet Anda.');
    } finally {
      setSending(false);
    }
  }

  function onMessageLongPress(item) {
    if (item.is_pending) return;
    const actions = [
      { text: 'Balas Pesan', onPress: () => setReplyTo(item) },
    ];
    if (item.is_mine && typeof item.id === 'number') {
      actions.push({
        text: 'Hapus Pesan',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await deleteChatMessage(item.id);
            if (res?.success) {
              setMessages((prev) => prev.filter((m) => m.id !== item.id));
            }
          } catch (e) {
            Alert.alert('Gagal', 'Tidak dapat menghapus pesan.');
          }
        },
      });
    }
    actions.push({ text: 'Batal', style: 'cancel' });
    Alert.alert('Opsi Pesan', item.type === 'image' ? '📷 Gambar' : (item.content || '').slice(0, 60), actions);
  }

  async function shareViewedImage() {
    if (!viewerUrl || savingImage) return;
    setSavingImage(true);
    try {
      const targetPath = FileSystem.cacheDirectory + 'bbm-img-' + Date.now() + '.jpg';
      const dl = await FileSystem.downloadAsync(viewerUrl, targetPath);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(dl.uri, { mimeType: 'image/jpeg', dialogTitle: 'Simpan / Bagikan Gambar' });
      }
    } catch (e) {
      Alert.alert('Gagal', 'Tidak dapat mengunduh gambar.');
    } finally {
      setSavingImage(false);
    }
  }

  async function savePersonalStatus() {
    setSavingStatus(true);
    try {
      const res = await updateChatStatus(statusDraft);
      if (res.success) {
        setMeInfo((p) => ({ ...p, chat_status: res.chat_status || '' }));
        setStatusModalOpen(false);
      }
    } catch (e) {
      Alert.alert('Gagal', 'Tidak dapat menyimpan status.');
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([loadRooms(false), loadContacts()]);
    setRefreshing(false);
  }

  const filteredRooms = useMemo(() => {
    if (!searchQuery.trim()) return rooms;
    const q = searchQuery.toLowerCase();
    return rooms.filter((r) => {
      const name = (r.name || '').toLowerCase();
      const subDiv = (r.partner?.sub_division || '').toLowerCase();
      const last = (r.last_message?.content || '').toLowerCase();
      return name.includes(q) || subDiv.includes(q) || last.includes(q);
    });
  }, [rooms, searchQuery]);

  const filteredContacts = useMemo(() => {
    if (!searchQuery.trim()) return contacts;
    const q = searchQuery.toLowerCase();
    return contacts.filter((c) => {
      const name = (c.fullname || '').toLowerCase();
      const empId = (c.employee_id || '').toLowerCase();
      const subDiv = (c.sub_division || '').toLowerCase();
      return name.includes(q) || empId.includes(q) || subDiv.includes(q);
    });
  }, [contacts, searchQuery]);

  const onlineContactsCount = useMemo(() => contacts.filter((c) => c.is_online).length, [contacts]);
  const totalUnreadCount = useMemo(() => rooms.reduce((sum, r) => sum + (r.unread_count || 0), 0), [rooms]);

  if (loading && !rooms.length && !activeRoom) {
    return <Loading />;
  }

  // ==========================================
  // VIEW: ACTIVE BBM CHAT ROOM
  // ==========================================
  if (activeRoom) {
    const partnerName = activeRoom.partner?.fullname || activeRoom.name || 'Chat';
    const partnerAvatar = activeRoom.partner?.avatar || null;
    const partnerStatus = activeRoom.partner?.chat_status;
    const partnerSubDiv = activeRoom.partner?.sub_division || 'GGCLink Staff';
    const isPartnerOnline = !!activeRoom.partner?.is_online;

    return (
      <View style={styles.roomContainer}>
        {/* BBM Chat Room Topbar */}
        <View style={[styles.roomTopbar, { paddingTop: Math.max(insets.top, 12) + 6 }]}>
          <TouchableOpacity style={styles.backBtn} onPress={exitRoom} hitSlop={8}>
            <MaterialIcons name="arrow-back" size={23} color={colors.text} />
          </TouchableOpacity>

          <Avatar name={partnerName} uri={partnerAvatar} online={isPartnerOnline} size={40} />

          <View style={styles.roomHeaderCenter}>
            <Text style={styles.roomPartnerName} numberOfLines={1}>
              {partnerName}
            </Text>
            <Text style={isPartnerOnline ? styles.onlineStatusText : styles.offlineStatusText} numberOfLines={1}>
              {isPartnerOnline ? '● Online' : partnerSubDiv}
              {partnerStatus ? ` · "${partnerStatus}"` : ''}
            </Text>
          </View>

          <TouchableOpacity style={styles.pingBtn} onPress={sendPing} activeOpacity={0.75}>
            <MaterialIcons name="notifications-active" size={14} color="#fef08a" />
            <Text style={styles.pingBtnText}>PING!</Text>
          </TouchableOpacity>
        </View>

        {/* Messages List */}
        {loadingMessages ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={BBM_ACCENT} />
          </View>
        ) : messages.length === 0 ? (
          <View style={styles.emptyChatBox}>
            <View style={styles.emptyIconCircle}>
              <MaterialIcons name="chat-bubble-outline" size={38} color={BBM_ACCENT} />
            </View>
            <Text style={styles.emptyChatTitle}>Mulai Obrolan BBM</Text>
            <Text style={styles.emptyChatDesc}>
              Kirim pesan, foto, atau tekan tombol PING! untuk menyapa {partnerName}.
            </Text>
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item, idx) => String(item.id || idx)}
            contentContainerStyle={styles.messagesList}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              hasMore ? (
                <TouchableOpacity style={styles.loadOlderBtn} onPress={loadOlderMessages} disabled={loadingOlder}>
                  <Text style={styles.loadOlderText}>{loadingOlder ? 'Memuat...' : 'Muat pesan sebelumnya'}</Text>
                </TouchableOpacity>
              ) : null
            }
            renderItem={({ item, index }) => {
              const prev = index > 0 ? messages[index - 1] : null;
              const showDateSep =
                !prev || new Date(item.created_at).toDateString() !== new Date(prev.created_at).toDateString();
              const isMine = !!item.is_mine;
              const isPing = item.type === 'ping';
              const isImage = item.type === 'image' && item.file_url;

              return (
                <View>
                  {showDateSep ? (
                    <View style={styles.dateSeparator}>
                      <Text style={styles.dateSeparatorText}>{fmtDateSeparator(item.created_at)}</Text>
                    </View>
                  ) : null}

                  <View style={[styles.messageRow, isMine ? styles.messageRowMine : styles.messageRowOther]}>
                    {!isMine ? (
                      <View style={{ marginRight: 7, alignSelf: 'flex-end', marginBottom: 2 }}>
                        <Avatar name={item.sender_name} uri={item.sender_avatar} size={28} />
                      </View>
                    ) : null}

                    <Pressable
                      onLongPress={() => onMessageLongPress(item)}
                      delayLongPress={300}
                      style={[
                        styles.bubble,
                        isPing
                          ? styles.bubblePing
                          : isMine
                          ? styles.bubbleMine
                          : styles.bubbleOther,
                      ]}
                    >
                      {/* Reply Quote */}
                      {item.reply_to ? (
                        <View style={[styles.quoteBox, isMine ? styles.quoteBoxMine : styles.quoteBoxOther]}>
                          <Text style={styles.quoteSender} numberOfLines={1}>
                            {item.reply_to.sender_name}
                          </Text>
                          <Text style={styles.quoteText} numberOfLines={2}>
                            {item.reply_to.type === 'image'
                              ? '📷 Gambar'
                              : item.reply_to.type === 'ping'
                              ? '🔔 PING!!!'
                              : item.reply_to.content}
                          </Text>
                        </View>
                      ) : null}

                      {/* Image Attachment */}
                      {isImage ? (
                        <TouchableOpacity
                          activeOpacity={0.9}
                          onPress={() => setViewerUrl(item.file_url)}
                          onLongPress={() => onMessageLongPress(item)}
                        >
                          <Image source={{ uri: item.file_url }} style={styles.chatImage} resizeMode="cover" />
                        </TouchableOpacity>
                      ) : null}

                      {/* Content */}
                      {isPing ? (
                        <View style={styles.pingContentRow}>
                          <MaterialIcons name="notifications-active" size={18} color="#f87171" />
                          <Text style={styles.pingText}>PING!!!</Text>
                        </View>
                      ) : item.content ? (
                        <Text
                          style={[
                            styles.messageText,
                            isMine ? styles.messageTextMine : styles.messageTextOther,
                            isImage && { marginTop: 6 },
                          ]}
                        >
                          {item.content}
                        </Text>
                      ) : null}

                      {/* Time + BBM D/R Badge */}
                      <View style={styles.metaRow}>
                        <Text style={[styles.timeText, isMine ? styles.timeTextMine : styles.timeTextOther]}>
                          {fmtTime(item.created_at)}
                        </Text>
                        {isMine ? <BbmStatusBadge item={item} /> : null}
                      </View>
                    </Pressable>
                  </View>
                </View>
              );
            }}
          />
        )}

        {/* Reply Quote Preview Bar */}
        {replyTo ? (
          <View style={styles.previewBar}>
            <View style={styles.previewStripe} />
            <View style={{ flex: 1 }}>
              <Text style={styles.previewTitle} numberOfLines={1}>
                Membalas {replyTo.sender_name}
              </Text>
              <Text style={styles.previewSub} numberOfLines={1}>
                {replyTo.type === 'image' ? '📷 Gambar' : replyTo.content}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setReplyTo(null)} hitSlop={8}>
              <MaterialIcons name="close" size={18} color={colors.muted} />
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Draft Image Preview Bar */}
        {draftImage ? (
          <View style={styles.previewBar}>
            <Image source={{ uri: draftImage.uri }} style={styles.draftThumb} />
            <View style={{ flex: 1 }}>
              <Text style={styles.previewTitle}>Gambar siap dikirim</Text>
              <Text style={styles.previewSub}>Tambahkan keterangan (opsional) lalu tekan kirim</Text>
            </View>
            <TouchableOpacity onPress={() => setDraftImage(null)} hitSlop={8}>
              <MaterialIcons name="close" size={18} color={colors.muted} />
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Chat Input Bar */}
        <View
          style={[
            styles.inputContainer,
            {
              paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 12),
              marginBottom: keyboardHeight > 0 ? keyboardHeight + (Platform.OS === 'android' ? insets.bottom : 0) : 0,
            },
          ]}
        >
          <TouchableOpacity style={styles.attachBtn} onPress={openAttachMenu} activeOpacity={0.75}>
            <MaterialIcons name="add-photo-alternate" size={22} color={BBM_ACCENT} />
          </TouchableOpacity>

          <TextInput
            style={styles.textInput}
            value={input}
            onChangeText={setInput}
            placeholder="Ketik pesan BBM..."
            placeholderTextColor={colors.muted}
            multiline
            maxLength={3000}
          />

          <TouchableOpacity
            style={[styles.sendBtn, !input.trim() && !draftImage && styles.sendBtnDisabled]}
            onPress={handleSend}
            disabled={(!input.trim() && !draftImage) || sending}
          >
            {sending ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <MaterialIcons name="send" size={20} color="#fff" />
            )}
          </TouchableOpacity>
        </View>

        {/* Fullscreen Image Lightbox */}
        <Modal visible={!!viewerUrl} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setViewerUrl(null)}>
          <View style={[styles.viewerBackdrop, { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24) }]}>
            <View style={styles.viewerTopbar}>
              <TouchableOpacity style={styles.viewerBtn} onPress={() => setViewerUrl(null)}>
                <MaterialIcons name="close" size={24} color="#fff" />
              </TouchableOpacity>
              <TouchableOpacity style={styles.viewerBtn} onPress={shareViewedImage} disabled={savingImage}>
                {savingImage ? (
                  <ActivityIndicator size="small" color="#fff" />
                ) : (
                  <MaterialIcons name="share" size={22} color="#fff" />
                )}
              </TouchableOpacity>
            </View>
            {viewerUrl ? (
              <Image source={{ uri: viewerUrl }} style={styles.viewerImage} resizeMode="contain" />
            ) : null}
          </View>
        </Modal>
      </View>
    );
  }

  // ==========================================
  // VIEW: BBM ROOMS LIST & CONTACTS DIRECTORY
  // ==========================================
  return (
    <View style={styles.container}>
      {/* BBM Profile Status Card */}
      <TouchableOpacity
        style={styles.bbmMeBar}
        activeOpacity={0.8}
        onPress={() => {
          setStatusDraft(meInfo.chat_status || '');
          setStatusModalOpen(true);
        }}
      >
        <Avatar name={meInfo.fullname} uri={meInfo.avatar} online size={42} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.bbmMeName} numberOfLines={1}>
              {meInfo.fullname}
            </Text>
            <View style={styles.bbmTag}>
              <Text style={styles.bbmTagText}>BBM</Text>
            </View>
          </View>
          <Text style={styles.bbmMeStatus} numberOfLines={1}>
            {meInfo.chat_status ? meInfo.chat_status : 'Ketuk untuk atur status pesan BBM Anda...'}
          </Text>
        </View>
        <MaterialIcons name="edit" size={16} color={BBM_ACCENT} />
      </TouchableOpacity>

      {/* Search Bar */}
      <View style={styles.searchBar}>
        <MaterialIcons name="search" size={19} color={colors.muted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Cari obrolan, rekan kerja, atau divisi..."
          placeholderTextColor={colors.muted}
          value={searchQuery}
          onChangeText={setSearchQuery}
        />
        {searchQuery ? (
          <TouchableOpacity onPress={() => setSearchQuery('')}>
            <MaterialIcons name="close" size={18} color={colors.muted} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* BBM Tab Switcher */}
      <View style={styles.tabSwitcher}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'rooms' && styles.tabBtnActive]}
          onPress={() => setActiveTab('rooms')}
        >
          <MaterialIcons name="forum" size={16} color={activeTab === 'rooms' ? BBM_ACCENT : colors.muted} />
          <Text style={[styles.tabBtnText, activeTab === 'rooms' && styles.tabBtnTextActive]}>
            Obrolan {totalUnreadCount > 0 ? `(${totalUnreadCount})` : `(${rooms.length})`}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'contacts' && styles.tabBtnActive]}
          onPress={() => setActiveTab('contacts')}
        >
          <MaterialIcons name="people" size={16} color={activeTab === 'contacts' ? BBM_ACCENT : colors.muted} />
          <Text style={[styles.tabBtnText, activeTab === 'contacts' && styles.tabBtnTextActive]}>
            Kontak · {onlineContactsCount} Online
          </Text>
        </TouchableOpacity>
      </View>

      {error ? <Error message={error} onRetry={() => loadRooms(true)} /> : null}

      {activeTab === 'rooms' ? (
        filteredRooms.length === 0 ? (
          <View style={styles.emptyContainer}>
            <MaterialIcons name={searchQuery ? 'search-off' : 'chat-bubble-outline'} size={52} color={colors.muted} />
            <Text style={styles.emptyTitle}>
              {searchQuery ? 'Tidak Ada Obrolan Sesuai' : 'Belum Ada Obrolan'}
            </Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery
                ? `Tidak ditemukan obrolan dengan kata kunci "${searchQuery}".`
                : 'Pilih tab "Kontak" untuk mulai chat BBM dengan rekan kerja.'}
            </Text>
            {!searchQuery ? (
              <TouchableOpacity style={styles.switchTabBtn} onPress={() => setActiveTab('contacts')}>
                <MaterialIcons name="people" size={16} color="#fff" />
                <Text style={styles.switchTabBtnText}>Buka Daftar Kontak ›</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : (
          <FlatList
            style={{ flex: 1 }}
            data={filteredRooms}
            keyExtractor={(item) => String(item.id)}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
            contentContainerStyle={styles.roomsList}
            renderItem={({ item }) => {
              const partner = item.partner;
              const name = partner?.fullname || item.name || 'Chat';
              const lastMsg = item.last_message;
              const isOnline = !!partner?.is_online;
              const unread = item.unread_count || 0;

              return (
                <TouchableOpacity
                  style={[styles.roomCard, unread > 0 && styles.roomCardUnread]}
                  onPress={() => openRoom(item)}
                  activeOpacity={0.72}
                >
                  <Avatar name={name} uri={partner?.avatar} online={isOnline} size={48} />

                  <View style={styles.roomCardCenter}>
                    <View style={styles.roomCardTopRow}>
                      <Text style={[styles.roomCardName, unread > 0 && styles.roomCardNameBold]} numberOfLines={1}>
                        {name}
                      </Text>
                      <Text style={[styles.roomCardTime, unread > 0 && { color: BBM_ACCENT, fontWeight: '700' }]}>
                        {lastMsg ? lastMsg.time_ago || fmtTime(lastMsg.created_at) : ''}
                      </Text>
                    </View>

                    <Text style={styles.roomCardSubDiv} numberOfLines={1}>
                      {partner?.sub_division || 'Staff'}
                      {partner?.chat_status ? ` · "${partner.chat_status}"` : ''}
                    </Text>

                    <View style={styles.roomCardBottomRow}>
                      <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, marginRight: 8 }}>
                        {lastMsg?.is_mine ? <BbmStatusBadge item={lastMsg} compact /> : null}
                        <Text
                          style={[
                            styles.roomCardLastMsg,
                            unread > 0 && styles.roomCardLastMsgUnread,
                            lastMsg?.type === 'ping' && { color: '#f87171', fontWeight: '700' },
                          ]}
                          numberOfLines={1}
                        >
                          {lastMsgPreview(lastMsg)}
                        </Text>
                      </View>

                      {unread > 0 ? (
                        <View style={styles.unreadBadge}>
                          <Text style={styles.unreadBadgeText}>{unread > 99 ? '99+' : unread}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )
      ) : filteredContacts.length === 0 ? (
        <View style={styles.emptyContainer}>
          <MaterialIcons name={searchQuery ? 'search-off' : 'people-outline'} size={52} color={colors.muted} />
          <Text style={styles.emptyTitle}>
            {searchQuery ? 'Karyawan Tidak Ditemukan' : 'Belum Ada Kontak'}
          </Text>
        </View>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={filteredContacts}
          keyExtractor={(item) => String(item.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
          contentContainerStyle={styles.roomsList}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.contactCard}
              onPress={() => openChatWithUser(item.id)}
              activeOpacity={0.72}
            >
              <Avatar name={item.fullname} uri={item.avatar} online={item.is_online} size={46} />
              <View style={styles.contactCenter}>
                <Text style={styles.contactName} numberOfLines={1}>
                  {item.fullname}
                </Text>
                <Text style={styles.contactSubDiv} numberOfLines={1}>
                  {item.sub_division} · {item.position}
                </Text>
                {item.chat_status ? (
                  <Text style={styles.contactStatus} numberOfLines={1}>
                    "{item.chat_status}"
                  </Text>
                ) : null}
              </View>
              <View style={styles.chatActionBtn}>
                <MaterialIcons name="chat" size={16} color={BBM_ACCENT} />
              </View>
            </TouchableOpacity>
          )}
        />
      )}

      {/* Personal Status Editor Modal */}
      <Modal visible={statusModalOpen} transparent animationType="fade" onRequestClose={() => setStatusModalOpen(false)}>
        <View style={styles.statusBackdrop}>
          <View style={styles.statusCard}>
            <Text style={styles.statusModalTitle}>Status Pesan BBM</Text>
            <Text style={styles.statusModalSub}>Tampilkan status singkat Anda ke rekan kerja di kontak.</Text>
            <TextInput
              style={styles.statusInput}
              value={statusDraft}
              onChangeText={setStatusDraft}
              placeholder="Mis. Siap dihubungi / Sedang di lapangan..."
              placeholderTextColor={colors.muted}
              maxLength={120}
              autoFocus
            />
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              <TouchableOpacity
                style={[styles.statusActionBtn, { backgroundColor: colors.cardAlt }]}
                onPress={() => setStatusModalOpen(false)}
              >
                <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 13 }}>Batal</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.statusActionBtn, { backgroundColor: BBM_ACCENT }]}
                onPress={savePersonalStatus}
                disabled={savingStatus}
              >
                <Text style={{ color: '#fff', fontWeight: '700', fontSize: 13 }}>
                  {savingStatus ? 'Menyimpan...' : 'Simpan'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  roomContainer: { flex: 1, backgroundColor: '#070c18' },

  bbmMeBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 12,
    marginBottom: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: BBM_ACCENT + '44',
  },
  bbmMeName: { color: colors.text, fontSize: 14, fontWeight: 'bold', flexShrink: 1 },
  bbmTag: {
    backgroundColor: BBM_ACCENT + '22',
    borderWidth: 1,
    borderColor: BBM_ACCENT + '66',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  bbmTagText: { color: BBM_ACCENT, fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  bbmMeStatus: { color: colors.muted, fontSize: 12, marginTop: 2 },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 13, color: colors.text, padding: 0 },

  tabSwitcher: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 10,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 4,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: 8,
    gap: 6,
  },
  tabBtnActive: { backgroundColor: BBM_ACCENT + '22' },
  tabBtnText: { fontSize: 12, fontWeight: '600', color: colors.muted },
  tabBtnTextActive: { color: BBM_ACCENT, fontWeight: 'bold' },

  roomsList: { paddingHorizontal: 16, paddingBottom: 24, gap: 8 },
  roomCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  roomCardUnread: { borderColor: BBM_ACCENT + '88', backgroundColor: BBM_ACCENT + '12' },
  roomCardCenter: { flex: 1 },
  roomCardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  roomCardName: { fontSize: 14, fontWeight: '600', color: colors.text, flex: 1, marginRight: 8 },
  roomCardNameBold: { fontWeight: 'bold', color: '#fff' },
  roomCardTime: { fontSize: 10, color: colors.muted },
  roomCardSubDiv: { fontSize: 11, color: '#38bdf8', marginTop: 1 },
  roomCardBottomRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  roomCardLastMsg: { fontSize: 12, color: colors.muted, flex: 1 },
  roomCardLastMsgUnread: { color: colors.text, fontWeight: '600' },
  unreadBadge: {
    backgroundColor: BBM_ACCENT,
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    minWidth: 20,
    alignItems: 'center',
  },
  unreadBadgeText: { color: '#fff', fontSize: 10, fontWeight: 'bold' },

  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 12,
  },
  contactCenter: { flex: 1 },
  contactName: { fontSize: 14, fontWeight: 'bold', color: colors.text },
  contactSubDiv: { fontSize: 11, color: colors.muted, marginTop: 2 },
  contactStatus: { fontSize: 11, color: '#38bdf8', marginTop: 2, fontStyle: 'italic' },
  chatActionBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BBM_ACCENT + '1f',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BBM_ACCENT + '44',
  },

  avatar: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  avatarText: { fontWeight: 'bold' },
  onlineDot: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#22c55e',
    borderWidth: 2,
    borderColor: colors.bg,
  },

  bbmBadge: {
    minWidth: 16,
    height: 15,
    paddingHorizontal: 4,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bbmBadgeCompact: { minWidth: 14, height: 14, paddingHorizontal: 3 },
  bbmBadgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },

  emptyContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 30, gap: 10 },
  emptyTitle: { fontSize: 16, fontWeight: 'bold', color: colors.text },
  emptySubtitle: { fontSize: 12, color: colors.muted, textAlign: 'center', lineHeight: 18 },
  switchTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: BBM_ACCENT,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginTop: 6,
  },
  switchTabBtnText: { color: '#fff', fontSize: 12, fontWeight: 'bold' },

  roomTopbar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  backBtn: { padding: 4 },
  roomHeaderCenter: { flex: 1 },
  roomPartnerName: { fontSize: 15, fontWeight: 'bold', color: colors.text },
  onlineStatusText: { fontSize: 11, color: '#22c55e', fontWeight: '600', marginTop: 1 },
  offlineStatusText: { fontSize: 11, color: colors.muted, marginTop: 1 },
  pingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#b91c1c',
    borderWidth: 1,
    borderColor: '#f87171',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pingBtnText: { color: '#fff', fontSize: 11, fontWeight: '900', letterSpacing: 0.5 },

  centerContainer: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  emptyChatBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, gap: 10 },
  emptyIconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: BBM_ACCENT + '1a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyChatTitle: { fontSize: 16, fontWeight: 'bold', color: colors.text },
  emptyChatDesc: { fontSize: 12, color: colors.muted, textAlign: 'center', lineHeight: 18 },

  messagesList: { paddingHorizontal: 14, paddingVertical: 14, gap: 6 },
  loadOlderBtn: {
    alignSelf: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  loadOlderText: { color: BBM_ACCENT, fontSize: 11, fontWeight: '700' },

  dateSeparator: {
    alignSelf: 'center',
    backgroundColor: colors.card,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    marginVertical: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dateSeparatorText: { fontSize: 10, fontWeight: '600', color: colors.muted },

  messageRow: { flexDirection: 'row', marginVertical: 2 },
  messageRowMine: { justifyContent: 'flex-end' },
  messageRowOther: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '79%',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 6,
    borderRadius: 16,
  },
  bubbleMine: { backgroundColor: BBM_BUBBLE_MINE, borderBottomRightRadius: 4 },
  bubbleOther: {
    backgroundColor: colors.card,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bubblePing: {
    backgroundColor: '#450a0a',
    borderWidth: 1.5,
    borderColor: '#ef4444',
  },
  pingContentRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  pingText: { color: '#fca5a5', fontSize: 16, fontWeight: '900', letterSpacing: 1 },

  quoteBox: {
    borderLeftWidth: 3,
    paddingLeft: 8,
    paddingVertical: 4,
    marginBottom: 6,
    borderRadius: 4,
  },
  quoteBoxMine: { borderLeftColor: '#38bdf8', backgroundColor: 'rgba(0,0,0,0.22)' },
  quoteBoxOther: { borderLeftColor: BBM_ACCENT, backgroundColor: colors.bg },
  quoteSender: { color: '#7dd3fc', fontSize: 10, fontWeight: 'bold' },
  quoteText: { color: '#e2e8f0', fontSize: 11, marginTop: 1 },

  chatImage: { width: 220, height: 220, borderRadius: 12, backgroundColor: colors.bg },
  messageText: { fontSize: 14, lineHeight: 20 },
  messageTextMine: { color: '#ffffff' },
  messageTextOther: { color: colors.text },

  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 4, gap: 5 },
  timeText: { fontSize: 10 },
  timeTextMine: { color: '#bae6fd' },
  timeTextOther: { color: colors.muted },

  previewBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  previewStripe: { width: 3, height: 32, borderRadius: 2, backgroundColor: BBM_ACCENT },
  draftThumb: { width: 42, height: 42, borderRadius: 8, backgroundColor: colors.bg },
  previewTitle: { color: BBM_ACCENT, fontSize: 12, fontWeight: '700' },
  previewSub: { color: colors.muted, fontSize: 11, marginTop: 1 },

  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.card,
    paddingHorizontal: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  attachBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: BBM_ACCENT + '1a',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: BBM_ACCENT + '44',
  },
  textInput: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxHeight: 110,
    color: colors.text,
    fontSize: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: BBM_ACCENT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { backgroundColor: colors.muted + '44' },

  viewerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'space-between' },
  viewerTopbar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  viewerBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { flex: 1, width: '100%' },

  statusBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: 20 },
  statusCard: { backgroundColor: colors.card, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16 },
  statusModalTitle: { color: colors.text, fontSize: 16, fontWeight: 'bold' },
  statusModalSub: { color: colors.muted, fontSize: 12, marginTop: 4, marginBottom: 10 },
  statusInput: {
    backgroundColor: colors.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    padding: 12,
    fontSize: 13,
  },
  statusActionBtn: { flex: 1, paddingVertical: 11, borderRadius: 12, alignItems: 'center' },
});
