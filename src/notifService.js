import { Platform } from 'react-native';
import { buildSchedules } from './notifications';
import { getNotif, safeNotif } from './notifCompat';

async function setupHandler() {
  const mod = await getNotif();
  if (!mod) return;
  try {
    mod.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification?.request?.content?.data;
        if (data?.action === 'PING_LOCATION' || data?.type === 'PING_LOCATION') {
          return {
            shouldShowBanner: false,
            shouldShowList: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
          };
        }
        return {
          shouldShowAlert: true,
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: true,
        };
      },
    });
  } catch (e) {}
}

setupHandler();
ensureChannel();

let configured = false;

async function ensureChannel() {
  if (configured) return;
  if (Platform.OS === 'android') {
    await safeNotif(async (mod) => {
      await mod.setNotificationChannelAsync('default', {
        name: 'Notifikasi GGC Work',
        importance: mod.AndroidImportance.MAX,
        enableVibrate: true,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2563eb',
        sound: 'default',
        showBadge: true,
        lockscreenVisibility: mod.AndroidNotificationVisibility?.PUBLIC ?? 1,
      });
      await mod.setNotificationChannelAsync('chat_messages', {
        name: 'Pesan Chat GGC Work',
        importance: mod.AndroidImportance.MAX,
        enableVibrate: true,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#2563eb',
        sound: 'default',
        showBadge: true,
        lockscreenVisibility: mod.AndroidNotificationVisibility?.PUBLIC ?? 1,
      });
      await mod.setNotificationChannelAsync('attendance_reminders', {
        name: 'Pengingat Absensi GGC Work',
        importance: mod.AndroidImportance.MAX,
        enableVibrate: true,
        vibrationPattern: [0, 300, 200, 300],
        lightColor: '#e11d48',
        sound: 'default',
        showBadge: true,
        lockscreenVisibility: mod.AndroidNotificationVisibility?.PUBLIC ?? 1,
      });
      await mod.setNotificationChannelAsync('downloads', {
        name: 'Download File',
        importance: mod.AndroidImportance.DEFAULT,
        vibrationPattern: [0, 100],
        lightColor: '#2563eb',
        sound: null,
      });
    });
  }
  configured = true;
}

export async function requestNotifPermission() {
  try {
    await ensureChannel();
    const granted = await safeNotif(async (mod) => {
      const settings = await mod.getPermissionsAsync();
      let status = settings.status;
      if (status !== 'granted') {
        const req = await mod.requestPermissionsAsync();
        status = req.status;
      }
      return status === 'granted';
    }, false);
    return !!granted;
  } catch (e) {
    return false;
  }
}

export async function presentChatNotification({ messageId, roomId, senderId, senderName, content, type }) {
  try {
    await ensureChannel();
    return await safeNotif(async (mod) => {
      const isPing = type === 'ping';
      await mod.scheduleNotificationAsync({
        content: {
          title: isPing ? `🔔 PING!!! dari ${senderName || 'Rekan Kerja'}` : `💬 ${senderName || 'Rekan Kerja'}`,
          body: content || (isPing ? 'PING!!!' : 'Pesan baru'),
          data: {
            action: 'CHAT_MESSAGE',
            type: 'CHAT_MESSAGE',
            source: 'local_chat',
            message_id: messageId != null ? String(messageId) : '',
            room_id: roomId != null ? String(roomId) : '',
            sender_id: senderId != null ? String(senderId) : '',
            sender_name: senderName || '',
          },
          sound: 'default',
          channelId: 'chat_messages',
        },
        trigger: null,
      });
    }, null);
  } catch (e) {
    return null;
  }
}

export async function cancelAllReminders() {
  try {
    await safeNotif(async (mod) => {
      const all = await mod.getAllScheduledNotificationsAsync();
      const ids = all
        .filter((n) => n.content?.data?.kind === 'reminder')
        .map((n) => n.identifier);
      await Promise.all(ids.map((id) => mod.cancelScheduledNotificationAsync(id)));
    });
  } catch (e) {}
}

export async function syncReminders(props) {
  try {
    await ensureChannel();
    await safeNotif(async (mod) => {
      const desired = buildSchedules(props);
      const desiredKeys = new Set(desired.map((d) => d.key));
      const scheduled = await mod.getAllScheduledNotificationsAsync();
      const stale = scheduled
        .filter((n) => n.content?.data?.kind === 'reminder')
        .filter((n) => !desiredKeys.has(n.content.data.key));
      await Promise.all(
        stale.map((n) => mod.cancelScheduledNotificationAsync(n.identifier))
      );

      const haveKeys = new Set(
        scheduled
          .filter((n) => n.content?.data?.kind === 'reminder')
          .map((n) => n.content?.data?.key)
      );

      for (const d of desired) {
        if (haveKeys.has(d.key)) continue;
        await mod.scheduleNotificationAsync({
          content: {
            title: d.title,
            body: d.message,
            data: { key: d.key, kind: 'reminder', type: d.type },
            sound: 'default',
            channelId: (d.type === 'checkout' || d.type === 'checkin') ? 'attendance_reminders' : 'default',
          },
          trigger: {
            type: mod.SchedulableTriggerInputTypes.DATE,
            date: d.date,
          },
        });
      }
    });
  } catch (e) {}
}