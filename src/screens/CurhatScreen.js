import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Keyboard,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  createCurhatComment,
  createCurhatPost,
  deleteCurhatComment,
  deleteCurhatPost,
  getCurhatPost,
  getCurhatPosts,
  toggleCurhatLike,
  toggleCurhatPin,
} from '../curhatApi';
import { Loading, Error } from '../components';
import { colors } from '../theme';
import { fmtDate, fmtTime } from '../datefmt';

const X_BLUE = '#1d9bf0';
const X_HEART = '#f91880';
const AVATAR_PALETTE = ['#1d9bf0', '#7c3aed', '#059669', '#d97706', '#db2777', '#0891b2'];

function relTimeShort(dateString) {
  if (!dateString) return '';
  const date = new Date(dateString);
  const diff = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diff < 60) return 'Baru';
  if (diff < 3600) return Math.floor(diff / 60) + 'm';
  if (diff < 86400) return Math.floor(diff / 3600) + 'j';
  if (diff < 604800) return Math.floor(diff / 86400) + 'h';
  return fmtDate(date, { month: 'short' });
}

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

function Avatar({ name, uri, size = 42 }) {
  const bg = colorOf(name);
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: colors.cardAlt,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      />
    );
  }
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: bg + '33', borderColor: bg + '66' },
      ]}
    >
      <Text style={[styles.avatarText, { fontSize: size * 0.38 }]}>{initialsOf(name)}</Text>
    </View>
  );
}

function VerifiedTick({ badge }) {
  if (!badge) return null;
  const color = badge === 'gold' ? '#fbbf24' : badge === 'purple' ? '#a855f7' : X_BLUE;
  return <MaterialIcons name="verified" size={15} color={color} />;
}

function MediaGrid({ media, onPressImage }) {
  if (!Array.isArray(media) || !media.length) return null;
  if (media.length === 1) {
    return (
      <TouchableOpacity activeOpacity={0.9} onPress={() => onPressImage(media[0].url)} style={styles.singleMediaWrap}>
        <Image source={{ uri: media[0].url }} style={styles.singleMediaImg} resizeMode="cover" />
      </TouchableOpacity>
    );
  }
  return (
    <View style={styles.multiMediaGrid}>
      {media.slice(0, 4).map((m) => (
        <TouchableOpacity
          key={m.id || m.url}
          activeOpacity={0.9}
          onPress={() => onPressImage(m.url)}
          style={styles.multiMediaCell}
        >
          <Image source={{ uri: m.url }} style={styles.multiMediaImg} resizeMode="cover" />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function TweetItem({ post, onOpenThread, onLike, onShare, onMenu, onPressImage, highlight }) {
  const author = post.author || {};
  return (
    <TouchableOpacity
      activeOpacity={0.86}
      onPress={() => onOpenThread(post)}
      style={[styles.tweetRow, highlight && styles.tweetHighlight]}
    >
      {post.is_pinned ? (
        <View style={styles.pinnedRow}>
          <MaterialIcons name="push-pin" size={12} color={colors.muted} />
          <Text style={styles.pinnedLabel}>Postingan disematkan</Text>
        </View>
      ) : null}

      <View style={styles.tweetMain}>
        <Avatar name={author.fullname} uri={author.avatar} size={42} />

        <View style={styles.tweetBody}>
          {/* Header Row: Name + Verified + @handle + time + ⋯ */}
          <View style={styles.tweetHead}>
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'nowrap' }}>
              <Text style={styles.tweetName} numberOfLines={1}>
                {author.fullname || 'Karyawan'}
              </Text>
              <VerifiedTick badge={author.verified_badge} />
              <Text style={styles.tweetHandle} numberOfLines={1}>
                @{author.handle || 'staff'} · {relTimeShort(post.created_at)}
              </Text>
            </View>
            {post.can_delete || post.can_pin ? (
              <TouchableOpacity onPress={() => onMenu(post)} hitSlop={10} style={{ paddingLeft: 6 }}>
                <MaterialIcons name="more-horiz" size={18} color={colors.muted} />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Sub-division & Announcement tag */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 1, marginBottom: 4 }}>
            <Text style={styles.tweetDiv}>{author.sub_division || 'GGC Staff'}</Text>
            {post.type === 'announcement' ? (
              <View style={styles.announcePill}>
                <MaterialIcons name="campaign" size={11} color={colors.yellow} />
                <Text style={styles.announcePillText}>PENGUMUMAN</Text>
              </View>
            ) : null}
          </View>

          {/* Content */}
          {post.content ? <Text style={styles.tweetText}>{post.content}</Text> : null}

          {/* Attached Photos */}
          <MediaGrid media={post.media} onPressImage={onPressImage} />

          {/* X-style Bottom Action Bar */}
          <View style={styles.tweetActions}>
            <TouchableOpacity style={styles.tweetActionBtn} onPress={() => onOpenThread(post)} hitSlop={6}>
              <MaterialIcons name="chat-bubble-outline" size={17} color={colors.muted} />
              <Text style={styles.tweetActionCount}>{post.comments_count || 0}</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.tweetActionBtn} onPress={() => onLike(post.id)} hitSlop={6}>
              <MaterialIcons
                name={post.is_liked ? 'favorite' : 'favorite-border'}
                size={18}
                color={post.is_liked ? X_HEART : colors.muted}
              />
              <Text style={[styles.tweetActionCount, post.is_liked && { color: X_HEART, fontWeight: '700' }]}>
                {post.likes_count || 0}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.tweetActionBtn} onPress={() => onShare(post)} hitSlop={6}>
              <MaterialIcons name="share" size={17} color={colors.muted} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default function CurhatScreen({ user, onMarkRead, target, onTargetConsumed }) {
  const insets = useSafeAreaInsets();
  const [posts, setPosts] = useState([]);
  const [filter, setFilter] = useState('all'); // 'all' | 'announcement' | 'mine'
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [canPin, setCanPin] = useState(false);
  const [error, setError] = useState('');
  const [highlightId, setHighlightId] = useState(null);

  // Composer Modal (X-style)
  const [composeOpen, setComposeOpen] = useState(false);
  const [composerText, setComposerText] = useState('');
  const [postType, setPostType] = useState('text');
  const [pinNewPost, setPinNewPost] = useState(false);
  const [draftImages, setDraftImages] = useState([]);
  const [posting, setPosting] = useState(false);

  // Thread Detail Modal
  const [threadPost, setThreadPost] = useState(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyInput, setReplyInput] = useState('');
  const [replyTarget, setReplyTarget] = useState(null); // { id, fullname }
  const [sendingReply, setSendingReply] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Fullscreen Image Viewer
  const [viewerUrl, setViewerUrl] = useState(null);
  const [sharingImage, setSharingImage] = useState(false);

  const listRef = useRef(null);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => setKeyboardHeight(e.endCoordinates.height)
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

  const loadFeed = useCallback(async (pageNum = 1, append = false) => {
    if (pageNum === 1 && !append) setLoading(true);
    try {
      const res = await getCurhatPosts({ filter, q: searchQuery, page: pageNum });
      if (res?.success) {
        const items = res.data || [];
        setPosts((prev) => (append ? [...prev, ...items.filter((x) => !prev.some((p) => p.id === x.id))] : items));
        setPage(res.meta?.current_page || pageNum);
        setHasMore(!!res.meta?.has_more);
        setCanPin(!!res.meta?.can_pin);
        setError('');
        if (pageNum === 1 && items.length) {
          onMarkRead?.();
        }
      }
    } catch (e) {
      setError(e.message || 'Gagal memuat lini masa.');
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, [filter, searchQuery, onMarkRead]);

  useEffect(() => {
    const t = setTimeout(() => loadFeed(1, false), searchQuery ? 300 : 0);
    return () => clearTimeout(t);
  }, [filter, searchQuery]);

  // Deep link to specific post from push notification
  useEffect(() => {
    if (!target) return;
    setHighlightId(target);
    openThread({ id: target });
    const t = setTimeout(() => setHighlightId(null), 2500);
    onTargetConsumed?.();
    return () => clearTimeout(t);
  }, [target]);

  async function onRefresh() {
    setRefreshing(true);
    await loadFeed(1, false);
  }

  async function onEndReached() {
    if (!hasMore || loadingMore || loading) return;
    setLoadingMore(true);
    await loadFeed(page + 1, true);
  }

  async function openThread(post) {
    setThreadPost(post.author ? post : null);
    setReplyInput('');
    setReplyTarget(null);
    setLoadingThread(true);
    try {
      const res = await getCurhatPost(post.id);
      if (res?.success && res.data) {
        setThreadPost(res.data);
      }
    } catch (e) {
      Alert.alert('Gagal', e.message || 'Tidak dapat membuka detail postingan.');
    } finally {
      setLoadingThread(false);
    }
  }

  async function handleLike(postId) {
    // Optimistic toggle in feed & thread
    const toggle = (p) =>
      p.id === postId
        ? {
            ...p,
            is_liked: !p.is_liked,
            likes_count: Math.max(0, (p.likes_count || 0) + (p.is_liked ? -1 : 1)),
          }
        : p;
    setPosts((prev) => prev.map(toggle));
    setThreadPost((prev) => (prev ? toggle(prev) : prev));

    try {
      const res = await toggleCurhatLike(postId);
      if (res?.success) {
        const sync = (p) =>
          p.id === postId ? { ...p, is_liked: res.liked, likes_count: res.likes_count } : p;
        setPosts((prev) => prev.map(sync));
        setThreadPost((prev) => (prev ? sync(prev) : prev));
      }
    } catch (e) {}
  }

  async function handleShare(post) {
    const author = post.author?.fullname || 'Rekan GGC';
    const text = post.content ? `${author}: "${post.content}"` : `Postingan dari ${author} di Curhat GGC Work`;
    try {
      await Share.share({
        message: `${text}\n\nhttps://hrmggc.ggclinkgroup.com/social-feed#post-${post.id}`,
      });
    } catch (e) {}
  }

  function handleMenu(post) {
    const opts = [];
    if (post.can_pin) {
      opts.push({
        text: post.is_pinned ? 'Lepas Sematan' : 'Sematkan di Atas',
        onPress: async () => {
          try {
            const res = await toggleCurhatPin(post.id);
            if (res?.success) loadFeed(1, false);
          } catch (e) {
            Alert.alert('Gagal', e.message);
          }
        },
      });
    }
    if (post.can_delete) {
      opts.push({
        text: 'Hapus Postingan',
        style: 'destructive',
        onPress: () =>
          Alert.alert('Hapus Postingan', 'Postingan, foto, dan seluruh komentar akan dihapus permanen.', [
            { text: 'Batal', style: 'cancel' },
            {
              text: 'Hapus',
              style: 'destructive',
              onPress: async () => {
                try {
                  await deleteCurhatPost(post.id);
                  setPosts((prev) => prev.filter((p) => p.id !== post.id));
                  if (threadPost?.id === post.id) setThreadPost(null);
                } catch (e) {
                  Alert.alert('Gagal', e.message);
                }
              },
            },
          ]),
      });
    }
    opts.push({ text: 'Batal', style: 'cancel' });
    Alert.alert('Opsi Postingan', undefined, opts);
  }

  async function pickPostImage(fromCamera) {
    if (draftImages.length >= 4) {
      return Alert.alert('Batas Foto', 'Maksimal 4 foto dalam satu postingan.');
    }
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : Platform.OS === 'android'
      ? { granted: true }
      : await ImagePicker.requestMediaLibraryPermissionsAsync();

    if (!perm.granted) {
      Alert.alert('Izin diperlukan', 'Izinkan akses ' + (fromCamera ? 'kamera' : 'galeri') + ' untuk melampirkan foto.');
      return;
    }

    const opts = {
      mediaTypes: ['images'],
      quality: 0.72,
      allowsMultipleSelection: !fromCamera,
      selectionLimit: 4 - draftImages.length,
    };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return;
    const added = res.assets.slice(0, 4 - draftImages.length).map((a, i) => ({
      uri: a.uri,
      name: a.fileName || `curhat-${Date.now()}-${i}.jpg`,
      type: a.mimeType || 'image/jpeg',
    }));
    setDraftImages((prev) => [...prev, ...added].slice(0, 4));
  }

  async function submitPost() {
    if ((!composerText.trim() && !draftImages.length) || posting) return;
    setPosting(true);
    try {
      const res = await createCurhatPost({
        content: composerText.trim(),
        type: postType,
        isPinned: pinNewPost,
        images: draftImages,
      });
      if (res?.success && res.data) {
        setComposerText('');
        setDraftImages([]);
        setPostType('text');
        setPinNewPost(false);
        setComposeOpen(false);
        await loadFeed(1, false);
      }
    } catch (e) {
      Alert.alert('Gagal Memposting', e.message || 'Terjadi kesalahan.');
    } finally {
      setPosting(false);
    }
  }

  async function submitReply() {
    if (!threadPost || !replyInput.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const res = await createCurhatComment(threadPost.id, replyInput.trim(), replyTarget?.id || null);
      if (res?.success && res.data) {
        const newComment = res.data;
        setReplyInput('');
        setReplyTarget(null);
        setThreadPost((prev) =>
          prev
            ? {
                ...prev,
                comments_count: res.comments_count,
                comments: [...(prev.comments || []), newComment],
              }
            : prev
        );
        setPosts((prev) =>
          prev.map((p) => (p.id === threadPost.id ? { ...p, comments_count: res.comments_count } : p))
        );
      }
    } catch (e) {
      Alert.alert('Gagal', e.message || 'Tidak dapat mengirim balasan.');
    } finally {
      setSendingReply(false);
    }
  }

  async function handleDeleteComment(comment) {
    Alert.alert('Hapus Balasan', 'Yakin ingin menghapus balasan ini?', [
      { text: 'Batal', style: 'cancel' },
      {
        text: 'Hapus',
        style: 'destructive',
        onPress: async () => {
          try {
            const res = await deleteCurhatComment(comment.id);
            setThreadPost((prev) =>
              prev
                ? {
                    ...prev,
                    comments_count: res.comments_count,
                    comments: (prev.comments || []).filter((c) => c.id !== comment.id),
                  }
                : prev
            );
            setPosts((prev) =>
              prev.map((p) => (p.id === threadPost?.id ? { ...p, comments_count: res.comments_count } : p))
            );
          } catch (e) {
            Alert.alert('Gagal', e.message);
          }
        },
      },
    ]);
  }

  async function shareViewedImage() {
    if (!viewerUrl || sharingImage) return;
    setSharingImage(true);
    try {
      const targetPath = FileSystem.cacheDirectory + 'curhat-img-' + Date.now() + '.jpg';
      const dl = await FileSystem.downloadAsync(viewerUrl, targetPath);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(dl.uri, { mimeType: 'image/jpeg', dialogTitle: 'Bagikan Foto' });
      }
    } catch (e) {
      Alert.alert('Gagal', 'Tidak dapat mengunduh foto.');
    } finally {
      setSharingImage(false);
    }
  }

  return (
    <View style={styles.container}>
      {/* X-Style Header */}
      <View style={styles.xHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={styles.xLogoBadge}>
            <Text style={styles.xLogoText}>𝕏</Text>
          </View>
          <View>
            <Text style={styles.xTitle}>Curhat</Text>
            <Text style={styles.xSub}>Lini masa GGCLink Group</Text>
          </View>
        </View>
        <TouchableOpacity
          style={styles.xIconBtn}
          onPress={() => {
            setSearchOpen((v) => !v);
            if (searchOpen) setSearchQuery('');
          }}
        >
          <MaterialIcons name={searchOpen ? 'close' : 'search'} size={20} color={colors.text} />
        </TouchableOpacity>
      </View>

      {searchOpen ? (
        <View style={styles.searchBar}>
          <MaterialIcons name="search" size={18} color={colors.muted} />
          <TextInput
            style={styles.searchInput}
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Cari postingan atau nama rekan..."
            placeholderTextColor={colors.muted}
            autoFocus
          />
          {searchQuery ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <MaterialIcons name="close" size={17} color={colors.muted} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {/* X-Style Filter Tabs */}
      <View style={styles.xTabs}>
        {[
          { k: 'all', label: 'Untuk Anda' },
          { k: 'announcement', label: 'Pengumuman' },
          { k: 'mine', label: 'Postingan Saya' },
        ].map((t) => {
          const active = filter === t.k;
          return (
            <TouchableOpacity key={t.k} style={styles.xTabItem} onPress={() => setFilter(t.k)}>
              <Text style={[styles.xTabText, active && styles.xTabTextActive]}>{t.label}</Text>
              {active ? <View style={styles.xTabIndicator} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {error && !posts.length ? (
        <Error message={error} onRetry={() => loadFeed(1, false)} />
      ) : loading && !posts.length ? (
        <Loading />
      ) : (
        <FlatList
          ref={listRef}
          data={posts}
          keyExtractor={(p) => String(p.id)}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingBottom: 90 }}
          ListEmptyComponent={
            <View style={styles.emptyFeed}>
              <MaterialIcons name="forum" size={44} color={colors.muted} />
              <Text style={styles.emptyFeedTitle}>Belum ada postingan</Text>
              <Text style={styles.emptyFeedText}>
                Ketuk tombol + di kanan bawah untuk membagikan kabar atau diskusi pertama!
              </Text>
            </View>
          }
          ListFooterComponent={
            loadingMore ? <ActivityIndicator style={{ marginVertical: 18 }} color={X_BLUE} /> : null
          }
          renderItem={({ item }) => (
            <TweetItem
              post={item}
              highlight={highlightId === item.id}
              onOpenThread={openThread}
              onLike={handleLike}
              onShare={handleShare}
              onMenu={handleMenu}
              onPressImage={setViewerUrl}
            />
          )}
        />
      )}

      {/* X-Style Floating Compose Button */}
      <TouchableOpacity style={styles.fab} activeOpacity={0.85} onPress={() => setComposeOpen(true)}>
        <MaterialIcons name="add" size={28} color="#fff" />
      </TouchableOpacity>

      {/* X-Style Compose Modal */}
      <Modal visible={composeOpen} animationType="slide" statusBarTranslucent onRequestClose={() => setComposeOpen(false)}>
        <View style={[styles.composeContainer, { paddingTop: Math.max(insets.top, 24) + 6, paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.composeTopbar}>
            <TouchableOpacity onPress={() => setComposeOpen(false)}>
              <Text style={styles.composeCancel}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.composeSubmit, (!composerText.trim() && !draftImages.length || posting) && styles.disabled]}
              disabled={(!composerText.trim() && !draftImages.length) || posting}
              onPress={submitPost}
            >
              <Text style={styles.composeSubmitText}>{posting ? 'Memposting...' : 'Posting'}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
            <View style={{ flexDirection: 'row', gap: 12 }}>
              <Avatar name={user?.fullname} uri={user?.avatar} size={42} />
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
                  <TouchableOpacity
                    style={[styles.typeChip, postType === 'text' && styles.typeChipActive]}
                    onPress={() => setPostType('text')}
                  >
                    <Text style={[styles.typeChipText, postType === 'text' && styles.typeChipTextActive]}>
                      💬 Diskusi
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.typeChip, postType === 'announcement' && styles.typeChipAnnounce]}
                    onPress={() => setPostType('announcement')}
                  >
                    <Text style={[styles.typeChipText, postType === 'announcement' && { color: colors.yellow }]}>
                      📢 Pengumuman
                    </Text>
                  </TouchableOpacity>
                  {canPin ? (
                    <TouchableOpacity
                      style={[styles.typeChip, pinNewPost && styles.typeChipActive]}
                      onPress={() => setPinNewPost((v) => !v)}
                    >
                      <Text style={[styles.typeChipText, pinNewPost && styles.typeChipTextActive]}>
                        📌 Sematkan
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                <TextInput
                  style={styles.composeInput}
                  value={composerText}
                  onChangeText={setComposerText}
                  placeholder="Apa yang sedang terjadi di GGCLink?"
                  placeholderTextColor={colors.muted}
                  multiline
                  maxLength={2000}
                  autoFocus
                />

                {draftImages.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, marginTop: 12 }}>
                    {draftImages.map((img, idx) => (
                      <View key={img.uri + idx} style={styles.draftImgWrap}>
                        <Image source={{ uri: img.uri }} style={styles.draftImg} />
                        <TouchableOpacity
                          style={styles.draftRemoveBtn}
                          onPress={() => setDraftImages((prev) => prev.filter((_, i) => i !== idx))}
                        >
                          <MaterialIcons name="close" size={14} color="#fff" />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                ) : null}
              </View>
            </View>
          </ScrollView>

          <View
            style={[
              styles.composeToolbar,
              {
                marginBottom: keyboardHeight > 0 ? keyboardHeight : 0,
              },
            ]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <TouchableOpacity onPress={() => pickPostImage(false)} style={styles.toolbarIconBtn}>
                <MaterialIcons name="photo-library" size={22} color={X_BLUE} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => pickPostImage(true)} style={styles.toolbarIconBtn}>
                <MaterialIcons name="photo-camera" size={22} color={X_BLUE} />
              </TouchableOpacity>
              <Text style={styles.photoCounter}>{draftImages.length}/4 foto</Text>
            </View>
            <Text style={[styles.charCounter, composerText.length > 1800 && { color: colors.yellow }]}>
              {composerText.length}/2000
            </Text>
          </View>
        </View>
      </Modal>

      {/* X-Style Thread / Post Detail Modal */}
      <Modal visible={!!threadPost} animationType="slide" statusBarTranslucent onRequestClose={() => setThreadPost(null)}>
        <View style={[styles.threadContainer, { paddingTop: Math.max(insets.top, 24) + 4 }]}>
          <View style={styles.threadTopbar}>
            <TouchableOpacity onPress={() => setThreadPost(null)} hitSlop={8}>
              <MaterialIcons name="arrow-back" size={23} color={colors.text} />
            </TouchableOpacity>
            <Text style={styles.threadTopTitle}>Postingan</Text>
            {threadPost && (threadPost.can_delete || threadPost.can_pin) ? (
              <TouchableOpacity onPress={() => handleMenu(threadPost)}>
                <MaterialIcons name="more-horiz" size={22} color={colors.muted} />
              </TouchableOpacity>
            ) : (
              <View style={{ width: 22 }} />
            )}
          </View>

          {threadPost ? (
            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }}>
              {/* Main Post Detail */}
              <View style={styles.threadMainPost}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Avatar name={threadPost.author?.fullname} uri={threadPost.author?.avatar} size={46} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={styles.tweetName}>{threadPost.author?.fullname}</Text>
                      <VerifiedTick badge={threadPost.author?.verified_badge} />
                    </View>
                    <Text style={styles.tweetHandle}>
                      @{threadPost.author?.handle} · {threadPost.author?.sub_division}
                    </Text>
                  </View>
                </View>

                {threadPost.type === 'announcement' ? (
                  <View style={[styles.announcePill, { marginTop: 10 }]}>
                    <MaterialIcons name="campaign" size={12} color={colors.yellow} />
                    <Text style={styles.announcePillText}>PENGUMUMAN RESMI</Text>
                  </View>
                ) : null}

                {threadPost.content ? (
                  <Text style={styles.threadMainContent}>{threadPost.content}</Text>
                ) : null}

                <MediaGrid media={threadPost.media} onPressImage={setViewerUrl} />

                <Text style={styles.threadTimestamp}>
                  {fmtTime(threadPost.created_at)} · {fmtDate(threadPost.created_at, { month: 'short' })}
                </Text>

                <View style={styles.threadStatsBar}>
                  <Text style={styles.threadStat}>
                    <Text style={styles.threadStatNum}>{threadPost.comments_count || 0}</Text> Balasan
                  </Text>
                  <Text style={styles.threadStat}>
                    <Text style={styles.threadStatNum}>{threadPost.likes_count || 0}</Text> Suka
                  </Text>
                </View>

                <View style={styles.threadActionRow}>
                  <TouchableOpacity style={styles.tweetActionBtn} onPress={() => handleLike(threadPost.id)}>
                    <MaterialIcons
                      name={threadPost.is_liked ? 'favorite' : 'favorite-border'}
                      size={20}
                      color={threadPost.is_liked ? X_HEART : colors.muted}
                    />
                    <Text style={[styles.tweetActionCount, threadPost.is_liked && { color: X_HEART }]}>Suka</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.tweetActionBtn} onPress={() => handleShare(threadPost)}>
                    <MaterialIcons name="share" size={20} color={colors.muted} />
                    <Text style={styles.tweetActionCount}>Bagikan</Text>
                  </TouchableOpacity>
                </View>
              </View>

              {/* Comments / Replies */}
              {loadingThread && !(threadPost.comments || []).length ? (
                <ActivityIndicator style={{ marginTop: 24 }} color={X_BLUE} />
              ) : !(threadPost.comments || []).length ? (
                <View style={{ padding: 30, alignItems: 'center' }}>
                  <Text style={{ color: colors.muted, fontSize: 13 }}>Belum ada balasan. Jadilah yang pertama!</Text>
                </View>
              ) : (
                (threadPost.comments || []).map((c) => {
                  const ca = c.author || {};
                  return (
                    <View key={c.id} style={styles.replyRow}>
                      <Avatar name={ca.fullname} uri={ca.avatar} size={36} />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Text style={styles.replyName} numberOfLines={1}>{ca.fullname}</Text>
                          <VerifiedTick badge={ca.verified_badge} />
                          <Text style={styles.tweetHandle}>· {relTimeShort(c.created_at)}</Text>
                          <View style={{ flex: 1 }} />
                          {c.can_delete ? (
                            <TouchableOpacity onPress={() => handleDeleteComment(c)} hitSlop={8}>
                              <MaterialIcons name="delete-outline" size={16} color={colors.muted} />
                            </TouchableOpacity>
                          ) : null}
                        </View>
                        {c.reply_to_name ? (
                          <Text style={styles.replyingToTag}>Membalas {c.reply_to_name}</Text>
                        ) : null}
                        <Text style={styles.replyText}>{c.content}</Text>
                        <TouchableOpacity
                          style={{ marginTop: 6, alignSelf: 'flex-start' }}
                          onPress={() => setReplyTarget({ id: c.id, fullname: ca.fullname })}
                        >
                          <Text style={{ color: X_BLUE, fontSize: 12, fontWeight: '600' }}>Balas</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </ScrollView>
          ) : null}

          {/* Sticky Reply Input */}
          {replyTarget ? (
            <View style={styles.replyTargetBar}>
              <Text style={{ color: X_BLUE, fontSize: 12 }}>Membalas {replyTarget.fullname}</Text>
              <TouchableOpacity onPress={() => setReplyTarget(null)}>
                <MaterialIcons name="close" size={16} color={colors.muted} />
              </TouchableOpacity>
            </View>
          ) : null}

          <View
            style={[
              styles.replyInputBar,
              {
                paddingBottom: keyboardHeight > 0 ? 10 : Math.max(insets.bottom, 16) + 4,
                marginBottom: keyboardHeight > 0 ? keyboardHeight : 0,
              },
            ]}
          >
            <Avatar name={user?.fullname} uri={user?.avatar} size={32} />
            <TextInput
              style={styles.replyInput}
              value={replyInput}
              onChangeText={setReplyInput}
              placeholder={replyTarget ? `Balas ${replyTarget.fullname}...` : 'Posting balasan Anda...'}
              placeholderTextColor={colors.muted}
              multiline
              maxLength={1000}
            />
            <TouchableOpacity
              style={[styles.replySendBtn, (!replyInput.trim() || sendingReply) && styles.disabled]}
              disabled={!replyInput.trim() || sendingReply}
              onPress={submitReply}
            >
              {sendingReply ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Text style={{ color: '#fff', fontWeight: 'bold', fontSize: 12 }}>Balas</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Fullscreen Image Lightbox */}
      <Modal visible={!!viewerUrl} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setViewerUrl(null)}>
        <View style={[styles.viewerBackdrop, { paddingTop: Math.max(insets.top, 24), paddingBottom: Math.max(insets.bottom, 24) }]}>
          <View style={styles.viewerTopbar}>
            <TouchableOpacity style={styles.viewerBtn} onPress={() => setViewerUrl(null)}>
              <MaterialIcons name="close" size={24} color="#fff" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.viewerBtn} onPress={shareViewedImage} disabled={sharingImage}>
              {sharingImage ? <ActivityIndicator size="small" color="#fff" /> : <MaterialIcons name="share" size={22} color="#fff" />}
            </TouchableOpacity>
          </View>
          {viewerUrl ? <Image source={{ uri: viewerUrl }} style={styles.viewerImage} resizeMode="contain" /> : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  xHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 8,
  },
  xLogoBadge: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: X_BLUE + '22',
    borderWidth: 1,
    borderColor: X_BLUE + '55',
    alignItems: 'center',
    justifyContent: 'center',
  },
  xLogoText: { color: '#fff', fontSize: 17, fontWeight: '900' },
  xTitle: { color: colors.text, fontSize: 19, fontWeight: 'bold' },
  xSub: { color: colors.muted, fontSize: 11 },
  xIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },

  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  searchInput: { flex: 1, color: colors.text, fontSize: 13, padding: 0 },

  xTabs: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  xTabItem: { flex: 1, alignItems: 'center', paddingVertical: 11, position: 'relative' },
  xTabText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  xTabTextActive: { color: '#fff', fontWeight: '800' },
  xTabIndicator: {
    position: 'absolute',
    bottom: 0,
    width: 54,
    height: 3,
    borderRadius: 2,
    backgroundColor: X_BLUE,
  },

  tweetRow: {
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tweetHighlight: { backgroundColor: X_BLUE + '14' },
  pinnedRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 32, marginBottom: 6 },
  pinnedLabel: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  tweetMain: { flexDirection: 'row', gap: 11 },
  tweetBody: { flex: 1 },
  tweetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  tweetName: { color: '#fff', fontSize: 14.5, fontWeight: 'bold', flexShrink: 1 },
  tweetHandle: { color: colors.muted, fontSize: 12, flexShrink: 2 },
  tweetDiv: { color: colors.muted, fontSize: 11 },
  announcePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.yellow + '18',
    borderWidth: 1,
    borderColor: colors.yellow + '44',
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  announcePillText: { color: colors.yellow, fontSize: 9, fontWeight: '800' },
  tweetText: { color: colors.text, fontSize: 14.5, lineHeight: 21, marginTop: 2 },

  singleMediaWrap: {
    marginTop: 10,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
  },
  singleMediaImg: { width: '100%', height: 210, backgroundColor: colors.cardAlt },
  multiMediaGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 10 },
  multiMediaCell: { width: '48.8%', height: 130, borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  multiMediaImg: { width: '100%', height: '100%', backgroundColor: colors.cardAlt },

  tweetActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, paddingRight: 28 },
  tweetActionBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 },
  tweetActionCount: { color: colors.muted, fontSize: 12.5 },

  avatar: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
  avatarText: { color: '#fff', fontWeight: 'bold' },

  emptyFeed: { alignItems: 'center', paddingVertical: 60, paddingHorizontal: 30, gap: 10 },
  emptyFeedTitle: { color: colors.text, fontSize: 16, fontWeight: 'bold' },
  emptyFeedText: { color: colors.muted, fontSize: 12, textAlign: 'center', lineHeight: 18 },

  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: X_BLUE,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: X_BLUE,
    shadowOpacity: 0.45,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
  },

  composeContainer: { flex: 1, backgroundColor: colors.bg },
  composeTopbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  composeCancel: { color: colors.text, fontSize: 15 },
  composeSubmit: { backgroundColor: X_BLUE, paddingHorizontal: 18, paddingVertical: 8, borderRadius: 999 },
  composeSubmitText: { color: '#fff', fontWeight: 'bold', fontSize: 14 },
  disabled: { opacity: 0.45 },

  typeChip: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  typeChipActive: { borderColor: X_BLUE, backgroundColor: X_BLUE + '22' },
  typeChipAnnounce: { borderColor: colors.yellow, backgroundColor: colors.yellow + '1a' },
  typeChipText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  typeChipTextActive: { color: X_BLUE },
  composeInput: { color: colors.text, fontSize: 16, lineHeight: 23, minHeight: 120, textAlignVertical: 'top' },

  draftImgWrap: { position: 'relative' },
  draftImg: { width: 110, height: 110, borderRadius: 12, borderWidth: 1, borderColor: colors.border },
  draftRemoveBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(0,0,0,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  composeToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.card,
  },
  toolbarIconBtn: { padding: 4 },
  photoCounter: { color: colors.muted, fontSize: 12 },
  charCounter: { color: colors.muted, fontSize: 12, fontWeight: '600' },

  threadContainer: { flex: 1, backgroundColor: colors.bg },
  threadTopbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  threadTopTitle: { color: colors.text, fontSize: 17, fontWeight: 'bold' },
  threadMainPost: { padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
  threadMainContent: { color: '#fff', fontSize: 16.5, lineHeight: 24, marginTop: 12 },
  threadTimestamp: { color: colors.muted, fontSize: 12, marginTop: 12 },
  threadStatsBar: {
    flexDirection: 'row',
    gap: 18,
    marginTop: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.border,
  },
  threadStat: { color: colors.muted, fontSize: 13 },
  threadStatNum: { color: '#fff', fontWeight: 'bold' },
  threadActionRow: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 10 },

  replyRow: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  replyName: { color: '#fff', fontSize: 13.5, fontWeight: 'bold', flexShrink: 1 },
  replyingToTag: { color: X_BLUE, fontSize: 11.5, marginTop: 1 },
  replyText: { color: colors.text, fontSize: 13.5, lineHeight: 19, marginTop: 3 },

  replyTargetBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 6,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  replyInputBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 10,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  replyInput: {
    flex: 1,
    backgroundColor: colors.bg,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    color: colors.text,
    fontSize: 13.5,
    maxHeight: 90,
  },
  replySendBtn: { backgroundColor: X_BLUE, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999 },

  viewerBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.95)', justifyContent: 'space-between' },
  viewerTopbar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  viewerBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  viewerImage: { flex: 1, width: '100%' },
});
