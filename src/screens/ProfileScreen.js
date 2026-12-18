import { useState } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';
import {
  ActivityIndicator,
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { colors, APP_VERSION } from '../theme';
import { BASE } from '../api';
import { uploadAvatar } from '../mobileApi';

function absUrl(u) {
  if (!u) return null;
  return u.startsWith('http') ? u : BASE + u;
}

function InfoRow({ icon, label, value }) {
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>
        <MaterialIcons name={icon} size={18} color={colors.accentLight} />
      </View>
      <View style={styles.infoBody}>
        <Text style={styles.infoLabel}>{label}</Text>
        <Text style={styles.infoValue}>{value || '-'}</Text>
      </View>
    </View>
  );
}

function ActionRow({ icon, label, hint, danger, onPress }) {
  return (
    <TouchableOpacity
      style={styles.actionRow}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={[styles.actionIcon, danger && styles.actionIconDanger]}>
        <MaterialIcons
          name={icon}
          size={18}
          color={danger ? colors.red : colors.accentLight}
        />
      </View>
      <View style={styles.infoBody}>
        <Text style={[styles.actionLabel, danger && { color: colors.red }]}>
          {label}
        </Text>
        {hint ? <Text style={styles.infoLabel}>{hint}</Text> : null}
      </View>
      <MaterialIcons name="chevron-right" size={20} color={colors.muted} />
    </TouchableOpacity>
  );
}

export default function ProfileScreen({ user, onChangePassword, onLogout, onOpenContract, onAvatarUpdated }) {
  const [avatar, setAvatar] = useState(absUrl(user.avatar));
  const [uploading, setUploading] = useState(false);

  async function choosePhoto(fromCamera) {
    const perm = fromCamera
      ? await ImagePicker.requestCameraPermissionsAsync()
      : Platform.OS === 'android'
      ? { granted: true } // Android Photo Picker tidak memerlukan izin
      : await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Izin diperlukan', 'Izinkan akses ' + (fromCamera ? 'kamera' : 'galeri') + ' untuk mengganti foto profil.');
      return;
    }
    const opts = { mediaTypes: ['images'], quality: 0.7, allowsEditing: true, aspect: [1, 1] };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.length) return;
    const a = res.assets[0];
    setUploading(true);
    try {
      const json = await uploadAvatar({ uri: a.uri, name: a.fileName || 'avatar.jpg', type: a.mimeType || 'image/jpeg' });
      setAvatar(absUrl(json.avatar) + '?t=' + Date.now());
      user.avatar = json.avatar;
      onAvatarUpdated?.(json.avatar);
    } catch (e) {
      Alert.alert('Gagal', e.message);
    } finally {
      setUploading(false);
    }
  }

  function changeAvatar() {
    Alert.alert('Foto Profil', 'Ambil foto baru atau pilih dari galeri.', [
      { text: 'Kamera', onPress: () => choosePhoto(true) },
      { text: 'Galeri', onPress: () => choosePhoto(false) },
      { text: 'Batal', style: 'cancel' },
    ]);
  }

  const initials = (user.fullname || 'G')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  function confirmLogout() {
    Alert.alert(
      'Keluar',
      'Yakin ingin keluar dari aplikasi?',
      [
        { text: 'Batal', style: 'cancel' },
        { text: 'Keluar', style: 'destructive', onPress: onLogout },
      ],
      { cancelable: true }
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.headerCard}>
        <TouchableOpacity style={styles.avatar} onPress={changeAvatar} activeOpacity={0.8} disabled={uploading}>
          {avatar ? (
            <Image source={{ uri: avatar }} style={styles.avatarImg} />
          ) : (
            <Text style={styles.avatarText}>{initials}</Text>
          )}
          <View style={styles.avatarEdit}>
            {uploading ? <ActivityIndicator size="small" color="#fff" /> : <MaterialIcons name="photo-camera" size={13} color="#fff" />}
          </View>
        </TouchableOpacity>
        <Text style={styles.name}>{user.fullname}</Text>
        <Text style={styles.position}>
          {user.position?.name || user.position || 'Karyawan'}
        </Text>
        <Text style={styles.dept}>
          {[user.division?.name, user.sub_division?.name]
            .filter(Boolean)
            .join(' · ') || '-'}
        </Text>
        {user.company?.name ? (
          <Text style={styles.company}>{user.company.name}</Text>
        ) : null}
      </View>

      <View style={styles.card}>
        <InfoRow icon="business" label="Perusahaan (PT)" value={user.company?.name} />
        <InfoRow icon="badge" label="NIP / Employee ID" value={user.employee_id} />
        <InfoRow icon="email" label="Email" value={user.email} />
        <InfoRow icon="wc" label="Jenis Kelamin" value={user.gender} />
        <InfoRow
          icon="work"
          label="Tipe Karyawan"
          value={user.employee_type}
        />
        <InfoRow
          icon="apartment"
          label="Divisi"
          value={user.division?.name}
        />
        <InfoRow
          icon="grid-view"
          label="Sub Divisi"
          value={user.sub_division?.name}
        />
      </View>

      <View style={styles.card}>
        {onOpenContract ? (
          <ActionRow
            icon="description"
            label="Kontrak Kerja"
            hint="Lihat, unduh & tanda tangani kontrak"
            onPress={onOpenContract}
          />
        ) : null}
        <ActionRow
          icon="lock"
          label="Ganti Kata Sandi"
          hint="Perbarui password akun kamu"
          onPress={onChangePassword}
        />
      </View>

      <View style={styles.notice}>
        <View style={styles.noticeIcon}>
          <MaterialIcons name="info-outline" size={20} color={colors.yellow} />
        </View>
        <View style={styles.infoBody}>
          <Text style={styles.noticeTitle}>Data kurang sesuai?</Text>
          <Text style={styles.noticeText}>
            Jika data profil di atas tidak sesuai (nama, divisi, jabatan, dan
            lainnya), silakan laporkan ke tim HR untuk diperbarui.
          </Text>
        </View>
      </View>

      <TouchableOpacity
        style={styles.logoutBtn}
        onPress={confirmLogout}
        activeOpacity={0.8}
      >
        <MaterialIcons name="logout" size={18} color={colors.red} />
        <Text style={styles.logoutText}>Keluar</Text>
      </TouchableOpacity>

      <Text style={styles.version}>GGC Work v{APP_VERSION}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 14,
    paddingBottom: 32,
  },
  headerCard: {
    backgroundColor: colors.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 22,
    alignItems: 'center',
    gap: 4,
  },
  avatar: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: colors.accent + '33',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  avatarImg: { width: 76, height: 76, borderRadius: 38 },
  avatarEdit: {
    position: 'absolute', right: -2, bottom: -2, width: 26, height: 26, borderRadius: 13,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: colors.card,
  },
  avatarText: {
    color: colors.accentLight,
    fontWeight: 'bold',
    fontSize: 28,
  },
  name: {
    color: colors.text,
    fontWeight: 'bold',
    fontSize: 20,
    textAlign: 'center',
  },
  company: {
    marginTop: 6,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    color: colors.yellow,
    textAlign: 'center',
  },
  position: {
    color: colors.accentLight,
    fontSize: 14,
    fontWeight: '600',
  },
  dept: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
  card: {
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.accent + '1a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoBody: {
    flex: 1,
  },
  infoLabel: {
    color: colors.muted,
    fontSize: 11,
  },
  infoValue: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 14,
    marginTop: 1,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  actionIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.accent + '1a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconDanger: {
    backgroundColor: colors.red + '1a',
  },
  actionLabel: {
    color: colors.text,
    fontWeight: '600',
    fontSize: 14,
  },
  notice: {
    flexDirection: 'row',
    gap: 12,
    backgroundColor: colors.yellow + '14',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.yellow + '33',
    padding: 14,
    alignItems: 'flex-start',
  },
  noticeIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: colors.yellow + '22',
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeTitle: {
    color: colors.yellow,
    fontWeight: 'bold',
    fontSize: 14,
  },
  noticeText: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.red + '14',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.red + '33',
    paddingVertical: 14,
  },
  logoutText: {
    color: colors.red,
    fontWeight: 'bold',
    fontSize: 15,
  },
  version: {
    color: colors.muted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 14,
    letterSpacing: 0.3,
  },
});
