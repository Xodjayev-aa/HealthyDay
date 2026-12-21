'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { escapeICSText, sleepSchedule, sumNutrition } from '@/lib/calculations';
import {
  Activity, ArrowDownRight, ArrowRight, Bell, CalendarDays, Check, CheckCircle2,
  CircleHelp, Cloud, Coffee, Download, Droplets, FileUp, Flame, GlassWater, Heart, Leaf, Moon, MoreHorizontal,
  Pill, Plus, Printer, Stethoscope, Sun, Sunrise, Upload, Watch, X, Zap,
  BookOpen, BriefcaseBusiness, ListTodo, UserRound
} from 'lucide-react';

type Reminder = { id: string; time: string; title: string; detail: string; kind: 'meal' | 'pill' | 'water' | 'class' | 'meeting' | 'task' | 'personal'; done: boolean };
type Meal = { foods: string[]; calories: number; protein: number; carbs: number; fats: number };
type MealLogItem = Meal & { id: string; time: string };
type PatientSnapshot = {
  schemaVersion: 1;
  patientName?: string;
  capturedAt?: string;
  capturedLocalTime: string;
  waterMl: number;
  waterGoalMl: number;
  reminders: Reminder[];
  meals: MealLogItem[];
  sleep: { firstEvent: string; prepMinutes: number; bedtime75: string; bedtime90: string; actualBedtime: string };
};
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }> };
const initialReminders: Reminder[] = []; // Start with an honest blank schedule; users add their own events.
const fmtTime = (h: number, m: number) => {
  const hour = ((h % 24) + 24) % 24;
  return `${hour % 12 || 12}:${String(m).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`;
};
const toMinutes = (time: string) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const toClock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const localClockValue = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
const localDayKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const formatNumber = (value: number) => Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
function IconBox({ children, tone = 'mint' }: { children: React.ReactNode; tone?: string }) {
  return <span className={`icon-box ${tone}`}>{children}</span>;
}

export default function Home() {
  const [dark, setDark] = useState(false);
  const [watchMode, setWatchMode] = useState(false);
  const [doctorMode, setDoctorMode] = useState(false);
  const [patientSnapshot, setPatientSnapshot] = useState<PatientSnapshot | null>(null);
  const [snapshotError, setSnapshotError] = useState('');
  const [actualBedtime, setActualBedtime] = useState('');
  const [todayLabel, setTodayLabel] = useState('');
  const [watchClock, setWatchClock] = useState('');
  const [currentMinute, setCurrentMinute] = useState(0);
  const [currentLocalTime, setCurrentLocalTime] = useState('00:00');
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [appInstalled, setAppInstalled] = useState(false);
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [localStateLoaded, setLocalStateLoaded] = useState(false);
  const [water, setWater] = useState(0);
  const [activeDayKey, setActiveDayKey] = useState('');
  const [newReminderOpen, setNewReminderOpen] = useState(false);
  const [newReminder, setNewReminder] = useState({ time: '09:00', title: '', detail: '', kind: 'task' as Reminder['kind'] });
  const [firstEvent, setFirstEvent] = useState('08:00');
  const [prep, setPrep] = useState(45);
  const [reminders, setReminders] = useState(initialReminders);
  const [mealLog, setMealLog] = useState<MealLogItem[]>([]);
  const [notifications, setNotifications] = useState(() => typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted');
  const [cloudLoadedFor, setCloudLoadedFor] = useState<string | null>(null);
  const [photo, setPhoto] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [mealName, setMealName] = useState('');
  const [meal, setMeal] = useState<Meal | null>(null);
  const [mealBusy, setMealBusy] = useState(false);
  const [mealError, setMealError] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [manual, setManual] = useState({ calories: '0', protein: '0', carbs: '0', fats: '0', foods: '' });
  const [toast, setToast] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const snapshotFileRef = useRef<HTMLInputElement>(null);
  const upcoming = useMemo(() => reminders.filter(r => !r.done).sort((a,b) => a.time.localeCompare(b.time))[0], [reminders]);
  const completed = reminders.filter(r => r.done).length;
  const progress = Math.min(100, Math.round(water / 2000 * 100));
  const schedule = sleepSchedule(firstEvent, prep);
  const bedtimeMinutes = (sleep: number) => sleepSchedule(firstEvent, prep, sleep).bedtime;
  const bedtime = (sleep: number) => fmtTime(Math.floor(bedtimeMinutes(sleep) / 60), bedtimeMinutes(sleep) % 60);
  const caffeine = fmtTime(Math.floor(schedule.caffeine / 60), schedule.caffeine % 60);
  const diagnosticData: PatientSnapshot = patientSnapshot ?? {
    schemaVersion: 1,
    capturedLocalTime: currentLocalTime,
    waterMl: water,
    waterGoalMl: 2000,
    reminders,
    meals: mealLog,
    sleep: { firstEvent, prepMinutes: prep, bedtime75: toClock(bedtimeMinutes(450)), bedtime90: toClock(bedtimeMinutes(540)), actualBedtime },
  };
  const reviewMinute = patientSnapshot ? toMinutes(patientSnapshot.capturedLocalTime || currentLocalTime) : currentMinute;
  const reviewWaterPercent = Math.round(diagnosticData.waterMl / Math.max(1, diagnosticData.waterGoalMl) * 100);
  const pillReminders = diagnosticData.reminders.filter(item => item.kind === 'pill');
  const takenPills = pillReminders.filter(item => item.done).length;
  const missedPills = pillReminders.filter(item => !item.done && toMinutes(item.time) <= reviewMinute).length;
  const upcomingPills = pillReminders.length - takenPills - missedPills;
  const mealTotals = sumNutrition(diagnosticData.meals);
  const lateMeals = diagnosticData.meals.filter(item => toMinutes(item.time) >= 22 * 60 || toMinutes(item.time) < 5 * 60);
  const bedtimeOffset = diagnosticData.sleep.actualBedtime ? (toMinutes(diagnosticData.sleep.actualBedtime) - toMinutes(diagnosticData.sleep.bedtime75) + 2160) % 1440 - 720 : null;
  const bedtimeDelta = bedtimeOffset === null ? null : Math.abs(bedtimeOffset);
  const authDisplayName = authUser?.user_metadata?.full_name || authUser?.user_metadata?.name || authUser?.email || '';
  const authEmail = authUser?.email || '';
  const accountInitial = (authDisplayName || 'G').trim().charAt(0).toUpperCase();
  useEffect(() => {
    const today = localDayKey();
    try {
      const saved = localStorage.getItem('healthyday-v1');
      if (saved) {
        const data = JSON.parse(saved);
        const sameDay = data.dayKey === today;
        if (sameDay) {
          if (typeof data.water === 'number') setWater(data.water);
          if (Array.isArray(data.mealLog)) setMealLog(data.mealLog);
          if (typeof data.actualBedtime === 'string') setActualBedtime(data.actualBedtime);
        } else if (data.dayKey && (typeof data.water === 'number' || Array.isArray(data.mealLog))) {
          const history = JSON.parse(localStorage.getItem('healthyday-history-v1') || '[]');
          const uniqueHistory = history.filter((entry: { dayKey?: string }) => entry?.dayKey !== data.dayKey);
          uniqueHistory.push({ dayKey: data.dayKey, water: Number(data.water) || 0, meals: Array.isArray(data.mealLog) ? data.mealLog : [] });
          localStorage.setItem('healthyday-history-v1', JSON.stringify(uniqueHistory.slice(-90)));
        }
        if (Array.isArray(data.reminders)) setReminders(data.reminders.map((item: Reminder) => ({ ...item, done: sameDay ? Boolean(item.done) : false })));
        if (typeof data.firstEvent === 'string') setFirstEvent(data.firstEvent);
        if (typeof data.prep === 'number') setPrep(data.prep);
        if (typeof data.dark === 'boolean') setDark(data.dark);
      }
    } catch { /* start with a clean day if saved data is unreadable */ }
    finally { setActiveDayKey(today); setLocalStateLoaded(true); }
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined' || !localStateLoaded || !activeDayKey) return;
    localStorage.setItem('healthyday-v1', JSON.stringify({ dayKey: activeDayKey, water, reminders, mealLog, actualBedtime, firstEvent, prep, dark }));
  }, [localStateLoaded, activeDayKey, water, reminders, mealLog, actualBedtime, firstEvent, prep, dark]);
  useEffect(() => {
    if (!localStateLoaded) return;
    const checkNewDay = () => {
      const today = localDayKey();
      if (activeDayKey && today !== activeDayKey) {
        try {
          const history = JSON.parse(localStorage.getItem('healthyday-history-v1') || '[]');
          const uniqueHistory = history.filter((entry: { dayKey?: string }) => entry?.dayKey !== activeDayKey);
          uniqueHistory.push({ dayKey: activeDayKey, water, meals: mealLog });
          localStorage.setItem('healthyday-history-v1', JSON.stringify(uniqueHistory.slice(-90)));
        } catch { /* history is best-effort */ }
        setActiveDayKey(today);
        setWater(0);
        setMealLog([]);
        setReminders(items => items.map(item => ({ ...item, done: false })));
        setActualBedtime('');
        setMeal(null);
        setMealError('');
        notify('A new day has started. Your daily progress is reset.');
      }
    };
    const timer = window.setInterval(checkNewDay, 15000);
    window.addEventListener('focus', checkNewDay);
    document.addEventListener('visibilitychange', checkNewDay);
    checkNewDay();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', checkNewDay);
      document.removeEventListener('visibilitychange', checkNewDay);
    };
  }, [localStateLoaded, activeDayKey, water, mealLog]);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let active = true;
    client.auth.getSession().then(({ data }) => {
      if (active) setAuthUser(data.session?.user ?? null);
    }).catch(error => console.error('Could not restore HealthyDay sign-in:', error));
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setAuthUser(session?.user ?? null);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  useEffect(() => {
    const client = supabase;
    const userId = authUser?.id;
    if (!client || !localStateLoaded) return;
    if (!userId) { setCloudLoadedFor(null); return; }
    let active = true;
    setCloudLoadedFor(null);
    client.from('healthyday_state').select('water_ml, reminders, first_event, day_key').eq('id', userId).maybeSingle().then(({ data, error }) => {
      if (!active) return;
      if (error) console.error('HealthyDay account restore failed:', error.message);
      if (data) {
        const today = localDayKey();
        const hasSavedDay = typeof data.day_key === 'string' && data.day_key.length > 0;
        const sameDay = hasSavedDay && data.day_key === today;
        setActiveDayKey(today);
        // Older rows receive an empty day_key from the migration. Keep this
        // browser's already-loaded state rather than overwriting it with zeroes.
        if (hasSavedDay) {
          setWater(sameDay && typeof data.water_ml === 'number' ? data.water_ml : 0);
          if (Array.isArray(data.reminders)) {
            setReminders((data.reminders as Reminder[]).map(item => ({
              ...item,
              done: sameDay ? Boolean(item.done) : false,
            })));
          }
        }
        if (typeof data.first_event === 'string') setFirstEvent(data.first_event);
      }
      setCloudLoadedFor(userId);
    });
    return () => { active = false; };
  }, [authUser?.id, localStateLoaded]);
  useEffect(() => {
    const client = supabase;
    const userId = authUser?.id;
    if (!client || !userId || !localStateLoaded || cloudLoadedFor !== userId) return;
    const timer = window.setTimeout(async () => {
      const { error } = await client.from('healthyday_state').upsert({
        id: userId,
        water_ml: water,
        reminders,
        first_event: firstEvent,
        day_key: activeDayKey,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
      if (error) console.error('HealthyDay account sync failed:', error.message);
    }, 400);
    return () => window.clearTimeout(timer);
  }, [authUser?.id, localStateLoaded, cloudLoadedFor, water, reminders, firstEvent, activeDayKey]);
  useEffect(() => {
    const updateClientClock = () => {
      const now = new Date();
      setTodayLabel(now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).toUpperCase());
      setWatchClock(now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
      setCurrentMinute(now.getHours() * 60 + now.getMinutes());
      setCurrentLocalTime(localClockValue(now));
    };
    updateClientClock();
    const timer = window.setInterval(updateClientClock, 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
    setAppInstalled(standalone);
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredInstallPrompt(event as InstallPromptEvent);
    };
    const onInstalled = () => { setAppInstalled(true); setDeferredInstallPrompt(null); notify('HealthyDay was installed'); };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(error => console.warn('HealthyDay offline support could not be registered:', error));
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);
  useEffect(() => {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const timers: number[] = [];
    reminders.filter(item => !item.done).forEach(item => {
      const [hours, minutes] = item.time.split(':').map(Number);
      const due = new Date();
      due.setHours(hours, minutes, 0, 0);
      const delay = due.getTime() - Date.now();
      if (delay > 0 && delay < 24 * 60 * 60 * 1000) {
        timers.push(window.setTimeout(async () => {
          const body = item.detail || 'It is time for your scheduled activity.';
          const tag = `${item.id}-${localDayKey()}`;
          try {
            const registration = await navigator.serviceWorker?.getRegistration('/');
            if (registration?.showNotification) {
              await registration.showNotification(item.title, {
                body,
                tag,
                icon: '/icons/healthyday-192.png',
                badge: '/icons/healthyday-192.png',
                vibrate: [250, 120, 250],
              } as NotificationOptions);
            } else {
              new Notification(item.title, { body, tag });
            }
          } catch (error) {
            console.warn('HealthyDay could not display a scheduled reminder:', error);
          }
          if ('vibrate' in navigator) navigator.vibrate([250, 120, 250]);
        }, delay));
      }
    });
    return () => timers.forEach(window.clearTimeout);
  }, [reminders, notifications, activeDayKey]);
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2800); };
  const addWater = (amount: number) => { setWater(v => Math.min(4000, v + amount)); notify(`Added ${amount} ml of water`); };
  const toggleReminder = (id: string) => setReminders(items => items.map(item => item.id === id ? { ...item, done: !item.done } : item));
  const addScheduledItem = () => {
    const title = newReminder.title.trim();
    if (!title) { notify('Give your reminder a title first'); return; }
    setReminders(items => [...items, {
      id: `event-${Date.now()}`,
      time: newReminder.time,
      title: title.slice(0, 80),
      detail: newReminder.detail.trim().slice(0, 160),
      kind: newReminder.kind,
      done: false,
    }].sort((a, b) => a.time.localeCompare(b.time)));
    setNewReminder({ time: '09:00', title: '', detail: '', kind: 'task' });
    setNewReminderOpen(false);
    notify('Added to your daily schedule');
  };
  const enableNotifications = async () => {
    if (!('Notification' in window)) { notify('Notifications are not supported in this browser'); return; }
    const permission = await Notification.requestPermission();
    setNotifications(permission === 'granted');
    if (permission === 'granted') {
      new Notification('HealthyDay reminders are on', { body: 'We’ll keep your daily rhythm in view.' });
      notify('Gentle reminders are on');
    } else notify('Notifications were not enabled');
  };
  const handlePhoto = (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) { notify('Choose a JPG, PNG, WEBP or GIF image'); return; }
    if (file.size > 3 * 1024 * 1024) { notify('Choose an image smaller than 3 MB'); return; }
    setPhoto(URL.createObjectURL(file)); setPhotoFile(file); setMeal(null); setMealError('');
  };
  const analyzeMeal = async () => {
    if (!mealName.trim() && !photo) { setMealError('Add a meal name or photo to get started.'); return; }
    setMealBusy(true); setMealError('');
    try {
      const image = photoFile ? await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(photoFile);
      }) : undefined;
      const response = await fetch('/api/analyze-meal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mealName, image }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Could not analyze this meal.');
      setMeal(data);
      setMealLog(items => [...items, { ...data, id: `meal-${Date.now()}`, time: currentLocalTime }]);
      setShowManual(false);
    } catch (error) { setMealError(error instanceof Error ? error.message : 'Something went wrong.'); setShowManual(true); }
    finally { setMealBusy(false); }
  };
  const saveManual = () => {
    const foods = manual.foods.split(',').map(s => s.trim()).filter(Boolean).slice(0, 10);
    const values = { calories: Number(manual.calories), protein: Number(manual.protein), carbs: Number(manual.carbs), fats: Number(manual.fats) };
    if (Object.values(values).some(value => !Number.isFinite(value) || value < 0 || value > 100000)) {
      setMealError('Enter valid non-negative nutrition values.');
      return;
    }
    if (!foods.length && Object.values(values).every(value => value === 0)) {
      setMealError('Add a food name or at least one nutrition value.');
      return;
    }
    const entry = { id: `meal-${Date.now()}`, time: currentLocalTime, foods, calories: Math.round(values.calories), protein: Math.round(values.protein), carbs: Math.round(values.carbs), fats: Math.round(values.fats) };
    setMeal(entry); setMealLog(items => [...items, entry]); setMealError('');
  };
  const signInWithGoogle = async () => {
    if (!supabase) { notify('Add your Supabase URL and anon key to enable sign-in'); return; }
    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
      if (error) notify(`Google sign-in failed: ${error.message}`);
    } catch { notify('Google sign-in could not be started. Check your connection and Supabase setup.'); }
    finally { setAuthBusy(false); }
  };
  const signOut = async () => {
    if (!supabase || !authUser) return;
    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) notify('Could not sign out. Try again.');
      else notify('Signed out — Guest Mode is still ready');
    } catch { notify('Could not sign out. Try again.'); }
    finally { setAuthBusy(false); }
  };
  const syncSupabase = async () => {
    if (!supabase) { notify('Add your Supabase URL and anon key to enable sync'); return; }
    try {
      const { error } = await supabase.from('healthyday_state').upsert({
        id: authUser?.id ?? 'guest',
        water_ml: water,
        reminders,
        first_event: firstEvent,
        day_key: activeDayKey,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'id' });
      if (error) throw error;
      notify(authUser ? 'Your day synced to your account' : 'Guest day synced with Supabase');
    } catch { notify('Sync failed — check your Supabase table and row-level security policy'); }
  };
  useEffect(() => {
    if (!installHelpOpen) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setInstallHelpOpen(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [installHelpOpen]);
  const installApp = async () => {
    if (deferredInstallPrompt) {
      try {
        await deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        setDeferredInstallPrompt(null);
        if (choice.outcome === 'accepted') notify('HealthyDay is ready to install');
        else setInstallHelpOpen(true);
      } catch { setInstallHelpOpen(true); }
      return;
    }
    setInstallHelpOpen(true);
  };
  const downloadDoctorReport = () => {
    const report = { ...diagnosticData, capturedAt: new Date().toISOString(), reportTitle: 'HealthyDay patient daily summary', note: 'Wellness tracking summary only; not a diagnosis or a substitute for clinical judgement.' };
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `healthyday-doctor-report-${new Date().toISOString().slice(0, 10)}.json`; link.click(); URL.revokeObjectURL(link.href);
    notify('Doctor report exported as JSON');
  };
  const importPatientSnapshot = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const value = JSON.parse(String(reader.result));
        if (!value || value.schemaVersion !== 1 || !Array.isArray(value.reminders) || !Array.isArray(value.meals) || !value.sleep || !Number.isFinite(value.waterMl) || !Number.isFinite(value.waterGoalMl)) throw new Error('This file is not a HealthyDay patient snapshot.');
        const validReminders = value.reminders.filter((item: Reminder) => item && typeof item.id === 'string' && typeof item.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.time) && typeof item.title === 'string' && typeof item.detail === 'string' && ['meal', 'pill', 'water', 'class', 'meeting', 'task', 'personal'].includes(item.kind) && typeof item.done === 'boolean');
        const validMeals = value.meals.filter((item: MealLogItem) => item && typeof item.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(item.time) && Array.isArray(item.foods) && ['calories', 'protein', 'carbs', 'fats'].every(key => Number.isFinite(Number((item as unknown as Record<string, unknown>)[key])))).map((item: MealLogItem, index: number) => ({ id: typeof item.id === 'string' ? item.id : `imported-meal-${index}`, time: item.time, foods: item.foods.map(String), calories: Math.max(0, Math.round(Number(item.calories))), protein: Math.max(0, Math.round(Number(item.protein))), carbs: Math.max(0, Math.round(Number(item.carbs))), fats: Math.max(0, Math.round(Number(item.fats))) }));
        const sleep = value.sleep;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(sleep.firstEvent) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sleep.bedtime75) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sleep.bedtime90) || (sleep.actualBedtime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(sleep.actualBedtime))) throw new Error('The snapshot sleep schedule is incomplete.');
        const imported: PatientSnapshot = {
          schemaVersion: 1,
          ...(typeof value.patientName === 'string' ? { patientName: value.patientName.slice(0, 100) } : {}),
          ...(typeof value.capturedAt === 'string' ? { capturedAt: value.capturedAt } : {}),
          capturedLocalTime: typeof value.capturedLocalTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value.capturedLocalTime) ? value.capturedLocalTime : '23:59',
          waterMl: Math.max(0, Number(value.waterMl)),
          waterGoalMl: Math.max(1, Number(value.waterGoalMl)),
          reminders: validReminders,
          meals: validMeals,
          sleep: { firstEvent: sleep.firstEvent, prepMinutes: Math.max(0, Number(sleep.prepMinutes) || 0), bedtime75: sleep.bedtime75, bedtime90: sleep.bedtime90, actualBedtime: typeof sleep.actualBedtime === 'string' ? sleep.actualBedtime : '' },
        };
        setPatientSnapshot(imported); setSnapshotError(''); setDoctorMode(true); notify('Patient snapshot loaded');
      } catch (error) { setSnapshotError(error instanceof Error ? error.message : 'Could not read this snapshot'); }
    };
    reader.onerror = () => setSnapshotError('Could not read this file');
    reader.readAsText(file);
  };
  const downloadCalendar = () => {
    // Floating DTSTART/DTEND preserve the user's local wall-clock time on import.
    const localStamp = (d: Date) => String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + 'T' + String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0') + '00';
    const utcStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const lineBreak = '\r\n';
    const events = reminders.map(r => {
      const [h, m] = r.time.split(':').map(Number);
      const start = new Date();
      start.setHours(h, m, 0, 0);
      const end = new Date(start.getTime() + 15 * 60000);
      return [
        'BEGIN:VEVENT',
        'UID:' + r.id + '@healthyday.app',
        'DTSTAMP:' + utcStamp(new Date()),
        'DTSTART:' + localStamp(start),
        'DTEND:' + localStamp(end),
        'SUMMARY:' + escapeICSText(r.title),
        'DESCRIPTION:' + escapeICSText(r.detail + ' · HealthyDay'),
        'BEGIN:VALARM',
        'TRIGGER:-PT0M',
        'ACTION:DISPLAY',
        'DESCRIPTION:' + escapeICSText(r.title),
        'END:VALARM',
        'END:VEVENT',
      ].join(lineBreak);
    }).join(lineBreak);
    const blob = new Blob([`BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//HealthyDay//Daily planner//EN\nCALSCALE:GREGORIAN\n${events}\nEND:VCALENDAR`], { type: 'text/calendar;charset=utf-8' });
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = 'healthyday-reminders.ics'; link.click(); URL.revokeObjectURL(link.href); notify('Your calendar file is ready');
  };

  if (watchMode) return <main className={`watch-shell ${dark ? 'dark' : ''}`}>
    <div className="watch-top"><button className="icon-button" onClick={() => setWatchMode(false)} aria-label="Exit Watch Glance Mode"><X size={18} /></button><span className="watch-label"><Watch size={15}/> GLANCE MODE</span><button className="icon-button" onClick={() => setDark(!dark)} aria-label="Toggle theme">{dark ? <Sun size={17}/> : <Moon size={17}/>}</button></div>
    <div className="watch-clock">{watchClock || '—:—'}</div><div className="watch-date">YOUR DAY, IN A GLANCE</div>
    <div className="watch-card"><div className="watch-card-label"><span className="live-dot"/> UP NEXT</div><div className="watch-event">{upcoming?.title || 'You’re all caught up'}</div><div className="watch-event-time">{upcoming ? `${fmtTime(...upcoming.time.split(':').map(Number) as [number, number])} · ${upcoming.detail}` : 'Enjoy a little breathing room'}</div></div>
    <div className="watch-card water-watch"><div className="watch-water-head"><span><Droplets size={16}/> WATER</span><b>{formatNumber(water)} <small>/ 2,000 ml</small></b></div><div className="progress-track"><span style={{ width: `${progress}%` }}/></div><button className="watch-add" onClick={() => addWater(250)}><Plus size={16}/> Add 250 ml</button></div>
    <button className="watch-back" onClick={() => setWatchMode(false)}><ArrowRight size={15}/> Back to your day</button>
  </main>;

  return <main className={`app-shell ${dark ? 'dark' : ''}`}>
    <aside className="sidebar"><a className="brand" href="#top"><span className="brand-mark"><Heart size={20} fill="currentColor"/></span><span>healthyday<span className="brand-period">.</span></span></a><div className="nav-caption">YOUR SPACE</div><a className={`nav-item ${!doctorMode ? 'active' : ''}`} href="#today"><Sunrise size={17}/> Today {!doctorMode && <span className="nav-dot"/>}</a><a className="nav-item" href="#sleep"><Moon size={17}/> Sleep planner</a><a className="nav-item" href="#nutrition"><Leaf size={17}/> Nutrition</a><a className="nav-item" href="#schedule"><CalendarDays size={17}/> Schedule</a><button className={`nav-item doctor-nav ${doctorMode ? 'active' : ''}`} onClick={() => setDoctorMode(!doctorMode)} title="Toggle Doctor View"><Stethoscope size={17}/> Doctor View</button><div className="sidebar-bottom"><div className="support-card"><span className="support-spark"><Zap size={15}/></span><b>A little better,<br/>every day.</b><p>Small steps make a healthy rhythm.</p><a href="#sleep">Explore your plan <ArrowRight size={13}/></a></div><button className="profile" onClick={authUser ? signOut : signInWithGoogle} title={authUser ? 'Sign out of your Google account' : 'Sign in with Google'}><span className="avatar">{authUser ? accountInitial : 'G'}</span><span><b>{authUser ? authDisplayName : 'Guest profile'}</b><small>{authUser ? authEmail : 'Saved on this device'}</small></span>{authUser ? <X size={16}/> : <MoreHorizontal size={19}/>}</button></div></aside>
    <section className="main-area" id="top"><header className="topbar"><div className="breadcrumbs">Your space <span>/</span> <b>{doctorMode ? 'Doctor view' : 'Today'}</b></div><div className="top-actions"><span className={`day-badge account-badge ${authUser ? 'has-account' : 'guest-account'}`} title={authUser ? `${authDisplayName} · ${authEmail}` : 'Guest mode'}><span className="green-dot"/> {authUser ? authDisplayName : 'Guest mode'}</span><button className={`google-auth-button ${authUser ? 'signed-in' : ''}`} onClick={authUser ? signOut : signInWithGoogle} disabled={authBusy} aria-label={authUser ? `Sign out ${authEmail || authDisplayName}` : 'Sign in with Google'}><span className="google-mark">{authUser ? accountInitial : 'G'}</span><span className="auth-button-label">{authBusy ? 'Connecting…' : authUser ? 'Sign out' : 'Sign in with Google'}</span><span className="auth-button-mobile">{authBusy ? '…' : authUser ? 'Sign out' : 'Google'}</span></button><button className="top-icon" onClick={() => setWatchMode(true)} aria-label="Open Watch Glance Mode" title="Watch Glance Mode"><Watch size={17}/></button><button className="install-app-button" onClick={installApp} aria-label="Install HealthyDay app" title={appInstalled ? 'Install or open HealthyDay' : 'Install HealthyDay'}><Download size={15}/><span>Install App</span></button><button className="top-icon" onClick={enableNotifications} title="Enable notifications" aria-label="Enable notifications"><Bell size={17}/>{notifications && <i/>}</button><button className="theme-toggle" onClick={() => setDark(!dark)} aria-label="Toggle dark mode">{dark ? <Sun size={16}/> : <Moon size={16}/>}</button></div></header>
    <div className={`content-wrap ${doctorMode ? 'doctor-content' : ''}`} id="today">{doctorMode ? <section className="doctor-view" aria-labelledby="doctor-heading">
      <div className="doctor-heading-row"><div><div className="eyebrow">PRIVATE WELLNESS SUMMARY</div><h1 id="doctor-heading">Doctor View<span> · </span>{diagnosticData.patientName || (patientSnapshot ? 'Imported patient' : 'Guest day')}</h1><p className="intro">A concise snapshot of hydration, medication, nutrition, and sleep-plan tracking.</p></div><span className="doctor-source"><span className="green-dot"/>{patientSnapshot ? 'Imported snapshot' : 'This device'}</span></div>
      <div className="doctor-toolbar">{patientSnapshot && <button className="doctor-action" onClick={() => { setPatientSnapshot(null); setSnapshotError(''); }}><ArrowRight size={15}/> Return to my day</button>}<button className="doctor-action" onClick={() => window.print()}><Printer size={15}/> Print report</button><button className="sync-primary doctor-export" onClick={downloadDoctorReport}><Download size={15}/> Export Doctor Report</button><button className="doctor-action" onClick={() => snapshotFileRef.current?.click()} aria-label="Import patient snapshot"><FileUp size={15}/> Import Patient Snapshot</button><input ref={snapshotFileRef} type="file" accept="application/json,.json" aria-label="Import patient snapshot file" hidden onChange={e => { importPatientSnapshot(e.target.files?.[0]); e.currentTarget.value = ''; }}/></div>
      {snapshotError && <p className="snapshot-error" role="alert">{snapshotError}</p>}
      <p className="doctor-disclaimer">Tracking summary for care conversations—not a diagnosis. Meal values are estimates; confirm all medication details with the patient.</p>
      <div className="doctor-summary-grid">
        <article className="doctor-card"><div className="doctor-card-label"><Droplets size={16}/> HYDRATION</div><strong>{reviewWaterPercent}<small>%</small></strong><p>{formatNumber(diagnosticData.waterMl)} / {formatNumber(diagnosticData.waterGoalMl)} ml goal</p><span className={`doctor-status ${reviewWaterPercent >= 100 ? 'good' : reviewWaterPercent < 50 && reviewMinute >= 17 * 60 ? 'attention' : ''}`}>{reviewWaterPercent >= 100 ? 'Daily goal reached' : reviewWaterPercent < 50 && reviewMinute >= 17 * 60 ? 'Below target for this time' : 'In progress'}</span></article>
        <article className="doctor-card"><div className="doctor-card-label"><Pill size={16}/> MEDICATIONS & PILLS</div><strong>{takenPills}<small> / {pillReminders.length}</small></strong><p>{missedPills} missed · {upcomingPills} upcoming</p><div className="doctor-mini-stats"><span className="good-text">{takenPills} taken</span><span className={missedPills ? 'attention-text' : ''}>{missedPills} overdue</span></div></article>
        <article className="doctor-card"><div className="doctor-card-label"><Flame size={16}/> MEAL LOG</div><strong>{formatNumber(mealTotals.calories)}<small> kcal</small></strong><p>{diagnosticData.meals.length} meal entries logged</p><div className="doctor-macro-line"><span>P {mealTotals.protein}g</span><span>C {mealTotals.carbs}g</span><span>F {mealTotals.fats}g</span></div></article>
        <article className="doctor-card"><div className="doctor-card-label"><Moon size={16}/> SLEEP SCHEDULE</div><strong className="doctor-bedtime">{fmtTime(...diagnosticData.sleep.bedtime75.split(':').map(Number) as [number, number])}</strong><p>Target bedtime · 7.5-hour plan</p>{bedtimeDelta === null ? <span className="doctor-status">Observed bedtime not recorded</span> : <span className={`doctor-status ${bedtimeDelta <= 30 ? 'good' : 'attention'}`}>{bedtimeDelta <= 30 ? 'Within 30 min of plan' : `${bedtimeDelta} min ${bedtimeOffset !== null && bedtimeOffset > 0 ? 'later' : 'earlier'} than plan`}</span>}</article>
      </div>
      <div className="doctor-detail-grid"><section className="panel doctor-detail-panel"><div className="panel-head"><div><div className="eyebrow">DOSE FOLLOW-THROUGH</div><h2>Medication & supplement check</h2></div><IconBox tone="lavender"><Pill size={17}/></IconBox></div><div className="doctor-list">{pillReminders.length ? pillReminders.map(item => { const overdue = !item.done && toMinutes(item.time) <= reviewMinute; return <div className="doctor-list-row" key={item.id}><span className={`doctor-list-dot ${item.done ? 'taken' : overdue ? 'missed' : 'pending'}`}/><span><b>{item.title}</b><small>{item.detail}</small></span><span className="doctor-list-time">{fmtTime(...item.time.split(':').map(Number) as [number, number])}</span><strong className={item.done ? 'good-text' : overdue ? 'attention-text' : ''}>{item.done ? 'Taken' : overdue ? 'Missed' : 'Upcoming'}</strong></div>; }) : <p className="doctor-empty">No medication reminders in this snapshot.</p>}</div></section>
      <section className="panel doctor-detail-panel"><div className="panel-head"><div><div className="eyebrow">NUTRITION PATTERNS</div><h2>Meals & estimated intake</h2></div><IconBox tone="peach"><Flame size={17}/></IconBox></div><div className="doctor-list">{diagnosticData.meals.length ? [...diagnosticData.meals].sort((a,b) => a.time.localeCompare(b.time)).map(item => { const late = toMinutes(item.time) >= 22 * 60 || toMinutes(item.time) < 5 * 60; return <div className="doctor-list-row meal-log-row" key={item.id}><span className={`doctor-list-dot ${late ? 'missed' : 'taken'}`}/><span><b>{item.foods.join(', ') || 'Meal estimate'}</b><small>{item.calories} kcal · P {item.protein}g · C {item.carbs}g · F {item.fats}g</small></span><span className="doctor-list-time">{fmtTime(...item.time.split(':').map(Number) as [number, number])}</span>{late && <strong className="attention-text">Late</strong>}</div>; }) : <p className="doctor-empty">No meals logged in this snapshot.</p>}</div><p className="doctor-pattern-note">{lateMeals.length ? `${lateMeals.length} late-night ${lateMeals.length === 1 ? 'entry' : 'entries'} (10 PM–5 AM) to discuss.` : 'No late-night meal entries in the 10 PM–5 AM window.'}</p></section>
      <section className="panel doctor-detail-panel sleep-detail"><div className="panel-head"><div><div className="eyebrow">SLEEP PLAN CONSISTENCY</div><h2>Tomorrow’s wind-down plan</h2></div><IconBox tone="lavender"><Moon size={17}/></IconBox></div><div className="sleep-plan-facts"><span>First event <b>{fmtTime(...diagnosticData.sleep.firstEvent.split(':').map(Number) as [number, number])}</b></span><span>Prep & commute <b>{diagnosticData.sleep.prepMinutes} min</b></span><span>7.5-hour bedtime <b>{fmtTime(...diagnosticData.sleep.bedtime75.split(':').map(Number) as [number, number])}</b></span><span>9-hour bedtime <b>{fmtTime(...diagnosticData.sleep.bedtime90.split(':').map(Number) as [number, number])}</b></span></div><label className="observed-bedtime">Observed bedtime {patientSnapshot ? <input type="time" value={diagnosticData.sleep.actualBedtime} readOnly/> : <input aria-label="Actual bedtime" type="time" value={actualBedtime} onChange={e => setActualBedtime(e.target.value)}/>}</label><p className="doctor-pattern-note">{bedtimeDelta === null ? 'Record an observed bedtime to compare it with the 7.5-hour target.' : bedtimeDelta <= 30 ? 'Observed bedtime is close to the suggested 90-minute sleep-cycle window.' : `Observed bedtime differs from the suggested time by ${bedtimeDelta} minutes.`}</p></section></div>
      <div className="doctor-bottom-note"><Activity size={15}/> These insights summarize entries in this snapshot only. Review context, goals, and clinical needs with the patient.</div>
    </section> : <><div className="greeting-row"><div><div className="eyebrow">{todayLabel || 'YOUR DAILY RHYTHM'}</div><h1>A good day starts <span>with you.</span></h1><p className="intro">A little structure, a lot more room to feel good.</p></div><button className="watch-button" onClick={() => setWatchMode(true)}><Watch size={16}/> Watch glance <ArrowRight size={14}/></button></div>
      <section className="hero-card"><div className="hero-copy"><span className="hero-kicker"><Sun size={14}/> YOUR DAILY RHYTHM</span><h2>Make today<br/>feel <em>lighter.</em></h2><p>You’ve already shown up for yourself<br className="desktop-break"/> {completed > 0 ? `${completed} time${completed > 1 ? 's' : ''} today.` : 'just by being here.'}</p><a href="#schedule" className="hero-link">See your day <ArrowRight size={15}/></a><div className="hero-orb orb-one"/><div className="hero-orb orb-two"/><div className="hero-flower">✳</div></div><div className="hero-art" aria-hidden="true"><div className="sun-disc"/><div className="hill hill-back"/><div className="hill hill-front"/><div className="hero-stem stem-a"/><div className="hero-stem stem-b"/><div className="hero-leaf leaf-a"/><div className="hero-leaf leaf-b"/><div className="hero-leaf leaf-c"/><div className="hero-leaf leaf-d"/><div className="hero-flowerpot"/></div><div className="hero-index">01 <span>— 04</span></div></section>
      <div className="section-heading"><div><div className="eyebrow">YOUR WELLNESS, AT A GLANCE</div><h2>Today’s overview</h2></div><button className="text-link" onClick={() => setWatchMode(true)}>Glance mode <ArrowRight size={14}/></button></div>
      <div className="stats-grid"><article className="stat-card water-stat"><div className="stat-top"><IconBox><Droplets size={17}/></IconBox><span className="stat-trend"><ArrowDownRight size={13}/> daily goal</span></div><div className="stat-number">{formatNumber(water)}<span> ml</span></div><div className="stat-label">Water so far <span>· 2,000 ml goal</span></div><div className="progress-track"><span style={{ width: `${progress}%` }}/></div><div className="stat-bottom"><span>{progress}% of your daily goal</span><button className="add-water" onClick={() => addWater(250)}><Plus size={15}/> 250 ml</button></div></article>
      <article className="stat-card sleep-stat" id="sleep"><div className="stat-top"><IconBox tone="lavender"><Moon size={17}/></IconBox><span className="soft-tag">TONIGHT’S PLAN</span></div><div className="sleep-times"><div><b>{bedtime(450)}</b><span>7.5 hours</span></div><div className="sleep-divider"/><div><b>{bedtime(540)}</b><span>9 hours</span></div></div><div className="stat-label">Suggested bedtime <span>· 90-min cycles</span></div><button className="planner-link" onClick={() => document.getElementById('sleep-form')?.scrollIntoView({ behavior: 'smooth' })}>Tune your sleep plan <ArrowRight size={13}/></button></article>
      <article className="stat-card meal-stat" id="nutrition"><div className="stat-top"><IconBox tone="peach"><Flame size={17}/></IconBox><span className="soft-tag">DAILY SNAPSHOT</span></div><div className="stat-number">{mealTotals.calories}<span> kcal</span></div><div className="stat-label">Nourishment so far <span>· a gentle guide</span></div><div className="macro-row"><span><i className="macro-dot protein"/> Protein <b>{mealTotals.protein}g</b></span><span><i className="macro-dot carbs"/> Carbs <b>{mealTotals.carbs}g</b></span><span><i className="macro-dot fats"/> Fats <b>{mealTotals.fats}g</b></span></div></article></div>
      <div className="lower-grid"><section className="panel timeline-panel" id="schedule"><div className="panel-head"><div><div className="eyebrow">A GENTLE NUDGE</div><h2>Your timeline</h2></div><span className="panel-icon" aria-hidden="true"><MoreHorizontal size={20}/></span></div><div className="timeline-meta"><span><span className="green-dot"/> {completed} of {reminders.length} done</span><button onClick={enableNotifications}><Bell size={13}/> {notifications ? 'Alerts on' : 'Turn on alerts'}</button></div><div className="timeline-list">{reminders.map((item, index) => <div className={`timeline-row ${item.done ? 'is-done' : ''}`} key={item.id}><span className="timeline-time">{fmtTime(...item.time.split(':').map(Number) as [number, number])}</span><span className={`timeline-rail ${index === reminders.length - 1 ? 'last' : ''}`}><span className={`timeline-icon ${item.kind}`}>{item.kind === 'water' ? <GlassWater size={15}/> : item.kind === 'meal' ? <Leaf size={15}/> : item.kind === 'class' ? <BookOpen size={15}/> : item.kind === 'meeting' ? <BriefcaseBusiness size={15}/> : item.kind === 'task' ? <ListTodo size={15}/> : item.kind === 'personal' ? <UserRound size={15}/> : <Pill size={15}/> }</span></span><div className="timeline-copy"><b>{item.title}</b><span>{item.detail}</span></div><button onClick={() => toggleReminder(item.id)} className={`check-button ${item.done ? 'checked' : ''}`} aria-label={item.done ? `Mark ${item.title} not done` : `Mark ${item.title} done`}>{item.done && <Check size={13}/>}</button></div>)}</div><button className="add-reminder" onClick={() => setNewReminderOpen(value => !value)}><Plus size={15}/> Add a class, meeting or reminder</button>{newReminderOpen && <form className="schedule-add-form" onSubmit={event => { event.preventDefault(); addScheduledItem(); }}><label>What is it called?<input required maxLength={80} value={newReminder.title} onChange={event => setNewReminder(value => ({ ...value, title: event.target.value }))} placeholder="e.g. Mathematics class"/></label><div className="schedule-add-fields"><label>Time<input type="time" required value={newReminder.time} onChange={event => setNewReminder(value => ({ ...value, time: event.target.value }))}/></label><label>Type<select value={newReminder.kind} onChange={event => setNewReminder(value => ({ ...value, kind: event.target.value as Reminder['kind'] }))}><option value="class">Class</option><option value="meeting">Meeting</option><option value="task">Task / deadline</option><option value="personal">Personal</option><option value="meal">Meal</option><option value="water">Water</option><option value="pill">Medication / supplement</option></select></label></div><label>Notes (optional)<input maxLength={160} value={newReminder.detail} onChange={event => setNewReminder(value => ({ ...value, detail: event.target.value }))} placeholder="Room, location or what to prepare"/></label><div className="schedule-add-actions"><button type="button" onClick={() => setNewReminderOpen(false)}>Cancel</button><button type="submit">Save to schedule</button></div></form>}</section>
      <div className="side-column"><section className="panel sleep-planner"><div className="panel-head"><div><div className="eyebrow">REVERSE PLAN</div><h2>Sleep, backwards.</h2></div><IconBox tone="lavender"><Moon size={17}/></IconBox></div><p className="panel-description">Start with tomorrow morning. We’ll find your wind-down time.</p><div className="input-grid" id="sleep-form"><label>First event tomorrow<input aria-label="First event tomorrow" type="time" value={firstEvent} onChange={e => setFirstEvent(e.target.value)}/></label><label>Prep & commute <span className="minute-input"><input aria-label="Preparation and commute minutes" type="number" min="0" max="240" value={prep} onChange={e => setPrep(Math.max(0, Number(e.target.value)))}/><small>min</small></span></label></div><div className="planner-results"><div><span><Moon size={14}/> 7.5 hours</span><b>{bedtime(450)}</b></div><div><span><Moon size={14}/> 9 hours</span><b>{bedtime(540)}</b></div></div><div className="caffeine-note"><Coffee size={15}/><span>Last coffee by <b>{caffeine}</b> for a calmer night</span></div></section>
      <section className="panel meal-panel"><div className="panel-head"><div><div className="eyebrow">CURIOUS ABOUT YOUR PLATE?</div><h2>Meal snapshot</h2></div><IconBox tone="peach"><Flame size={17}/></IconBox></div><p className="panel-description">A photo or a few words. Get a simple nutrition estimate.</p>{!meal ? <><div className={`upload-box ${photo ? 'has-photo' : ''}`} onClick={() => fileRef.current?.click()} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); handlePhoto(e.dataTransfer.files[0]); }} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && fileRef.current?.click()}>{photo ? <><img src={photo} alt="Meal selected for analysis"/><button className="remove-photo" onClick={e => { e.stopPropagation(); setPhoto(''); setPhotoFile(null); if (fileRef.current) fileRef.current.value = ''; }} aria-label="Remove photo"><X size={13}/></button></> : <><span className="upload-icon"><Upload size={17}/></span><b>Drop a photo or <u>browse</u></b><small>JPG, PNG, WEBP or GIF · up to 3 MB</small></>}</div><input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" capture="environment" aria-label="Choose meal photo" hidden onChange={e => handlePhoto(e.target.files?.[0])}/><div className="meal-or"><span/> OR <span/></div><div className="meal-name-row"><input aria-label="Meal name or description" placeholder="Try “avocado toast”" value={mealName} onChange={e => setMealName(e.target.value)} onKeyDown={e => e.key === 'Enter' && analyzeMeal()}/><button className="analyze-button" onClick={analyzeMeal} disabled={mealBusy} aria-label={mealBusy ? "Analyzing meal" : "Analyze meal"}>{mealBusy ? <span className="spinner"/> : <ArrowRight size={17}/>}</button></div>{mealError && <p className="meal-error">{mealError}</p>}<button className="manual-link" onClick={() => setShowManual(!showManual)}>Enter nutrition manually <ArrowRight size={12}/></button>{showManual && <div className="manual-form"><label>Meal / foods<input aria-label="Meal and foods" value={manual.foods} onChange={e => setManual({...manual, foods: e.target.value})}/></label><div>{(['calories','protein','carbs','fats'] as const).map((key) => <label key={key}>{key}<input aria-label={`${key} estimate`} type="number" min="0" max="100000" value={manual[key]} onChange={e => setManual({...manual, [key]: e.target.value})}/></label>)}</div><button onClick={saveManual}>Save estimate</button></div>}</> : <div className="meal-result"><div className="meal-result-top"><span className="result-check"><Check size={14}/></span><button className="reset-meal" onClick={() => { setMeal(null); setMealName(''); setPhoto(''); setPhotoFile(null); }}>Add another</button></div><h3>{meal.foods.join(', ') || 'Meal estimate'}</h3><div className="result-calories">{meal.calories}<span> kcal estimated</span></div><div className="result-macros"><span>Protein <b>{meal.protein}g</b></span><span>Carbs <b>{meal.carbs}g</b></span><span>Fats <b>{meal.fats}g</b></span></div><small>Estimates are a helpful guide, not medical advice.</small></div>}</section></div></div>
      <section className="sync-strip"><div className="sync-icon"><CalendarDays size={19}/></div><div className="sync-copy"><b>Your reminders, wherever you go.</b><span>Put your day on your calendar—or a watch that syncs with it.</span></div><div className="sync-buttons"><button className="sync-secondary" onClick={downloadCalendar}><CalendarDays size={15}/> Sync calendar <span>.ics</span></button><button className="sync-primary" onClick={syncSupabase}><Cloud size={15}/> {authUser ? 'Sync my data' : 'Sync guest data'}</button></div></section></>}
      <footer className="footer"><span><Heart size={13} fill="currentColor"/> Made for real life, at your pace.</span><span>HealthyDay <i>·</i> Your data stays yours <CircleHelp size={13}/></span></footer>
    </div></section>{toast && <div role="status" className="toast"><CheckCircle2 size={17}/>{toast}</div>}{installHelpOpen && <div className="modal-backdrop" onClick={() => setInstallHelpOpen(false)}><section className="install-modal" role="dialog" aria-modal="true" aria-labelledby="install-modal-title" onClick={event => event.stopPropagation()}><div className="install-modal-top"><span className="install-modal-icon"><Download size={18}/></span><button className="modal-close" onClick={() => setInstallHelpOpen(false)} aria-label="Close install instructions" autoFocus><X size={17}/></button></div><h2 id="install-modal-title">Install HealthyDay</h2><p className="install-modal-intro">Add your daily companion to your home screen for quick, app-like access.</p>{appInstalled && <div className="already-installed"><CheckCircle2 size={15}/> HealthyDay appears to be installed on this device already.</div>}<div className="install-instructions"><article><b>Chrome or Edge</b><span>Click the <strong>Install</strong> icon in the address bar. If it is not visible, open the browser menu and choose <strong>Install HealthyDay</strong>.</span></article><article><b>iPhone or iPad · Safari</b><span>Tap <strong>Share</strong>, then choose <strong>Add to Home Screen</strong>.</span></article></div><button className="install-modal-done" onClick={() => setInstallHelpOpen(false)}>Got it</button></section></div>}</main>;
}
