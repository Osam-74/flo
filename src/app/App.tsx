import React, { useState, useEffect, useRef, useCallback } from 'react';
import '../styles/fonts.css';

import { PinScreen }      from './components/PinScreen';
import { BusinessSelector } from './components/BusinessSelector';
import type { BizRecord } from './components/BusinessSelector';
import { AppHeader }      from './components/AppHeader';
import { BottomNav }      from './components/BottomNav';
import { Dashboard }      from './components/Dashboard';
import { LedgerTab }      from './components/LedgerTab';
import { AddEntrySheet }  from './components/AddEntrySheet';
import { CreditTab }      from './components/CreditTab';
import { PeopleTab }      from './components/PeopleTab';
import { ReportTab }      from './components/ReportTab';
import { SettingsTab }    from './components/SettingsTab';
import { DeleteModal, EditModal, PaymentModal, PickupModal, ClearModal, ToastContainer, showToast } from './components/Modals';
import { FeedUsageModal } from './components/FeedUsageModal';
import { PlanningTab } from './components/PlanningTab';

import type { Transaction, Person, Tab, AppMode, TxType, ViewUser, OperationalLesson, VaccinationRecord, LookAheadTask, WeeklyFarmReport } from './types';
import { sha256, sanitizeTxs, stripUndefined } from './utils';

/* ── Firebase config ───────────────────────────────── */
const FB = {
  apiKey: "AIzaSyDEl6cN6IYqAZrbwIxW36tFudj8OzxVbpQ",
  authDomain: "expense-4d9f5.firebaseapp.com",
  projectId: "expense-4d9f5",
  storageBucket: "expense-4d9f5.firebasestorage.app",
  messagingSenderId: "323704270723",
  appId: "1:323704270723:web:f5d7d6a2695d332937d0b6",
};

/* Firestore collection for the business registry */
const REGISTRY_DOC = ['cashbook_meta', 'businesses'];

const BIZ_ACCOUNT = { id: 'biz', name: 'Biz Account', role: 'biz', color: 'gold' };

/* ── Screen states ─────────────────────────────────── */
type Screen = 'selector' | 'pin' | 'app';

export default function App() {
  /* ── Screen / session ────────────────────────── */
  const [screen, setScreen] = useState<Screen>('selector');
  const [appMode, setAppMode] = useState<AppMode>('locked');
  const [isMasterAdmin, setIsMasterAdmin] = useState(false);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [viewerName, setViewerName] = useState<string | null>(null);

  /* ── Business registry (loaded from Firestore) ── */
  const [businesses, setBusinesses] = useState<BizRecord[]>([]);
  const [bizLoading, setBizLoading] = useState(true);

  /* ── Selected business ─────────────────────────── */
  const [selectedBiz, setSelectedBiz] = useState<BizRecord | null>(null);

  /* ── Business data ─────────────────────────────── */
  const [people,   setPeople]   = useState<Person[]>([]);
  const [txs,      setTxs]      = useState<Transaction[]>([]);
  const [currency, setCurrency] = useState('GHS');
  const [lessons, setLessons] = useState<OperationalLesson[]>([]);
  const [vaccinations, setVaccinations] = useState<VaccinationRecord[]>([]);
  const [lookAheadTasks, setLookAheadTasks] = useState<LookAheadTask[]>([]);
  const [weeklyFarmReports, setWeeklyFarmReports] = useState<WeeklyFarmReport[]>([]);

  /* ── UI state ──────────────────────────────────── */
  const [activeTab,   setActiveTab]   = useState<Tab>('dashboard');
  const [isAddOpen,   setIsAddOpen]   = useState(false);
  const [addInitType, setAddInitType] = useState<TxType>('income');
  const [dbStatus,    setDbStatus]    = useState('Connecting to Firebase…');
  const [installReady, setInstallReady] = useState(false);
  const [personFilterForLedger, setPersonFilterForLedger] = useState('all');
  const [balanceHidden, setBalanceHidden] = useState(false);

  /* ── Modal states ──────────────────────────────── */
  const [deleteModal, setDeleteModal] = useState<{ open: boolean; id: string; desc: string }>({ open: false, id: '', desc: '' });
  const [editModal,   setEditModal]   = useState<{ open: boolean; tx: Transaction | null }>({ open: false, tx: null });
  const [payModal,    setPayModal]    = useState<{ open: boolean; buyer: string }>({ open: false, buyer: '' });
  const [pickupModal, setPickupModal] = useState<{ open: boolean; buyer: string; pickupDate: string }>({ open: false, buyer: '', pickupDate: '' });
  const [clearModal,  setClearModal]  = useState(false);

  /* ── Feed daily prompt ───────────────────────────── */
  const [feedPrompt, setFeedPrompt] = useState<{ open: boolean; targetDate: string; missedDays: number }>({ open: false, targetDate: '', missedDays: 0 });

  /* ── Refs ──────────────────────────────────────── */
  const dbRef    = useRef<any>(null);
  const fsRef    = useRef<any>(null);
  const authRef  = useRef<any>(null);     // firebase-auth module
  const authInstRef = useRef<any>(null);  // Auth instance
  const syncRef  = useRef<ReturnType<typeof setTimeout>>();
  const promptRef = useRef<any>(null);
  const bizUnsubRef = useRef<any>(null); // unsubscribe for biz data listener
  const regUnsubRef = useRef<any>(null); // unsubscribe for registry listener
  const feedCheckedRef = useRef<string>(''); // tracks bizId+date already checked this session

  const isReadOnly = appMode === 'view';

  /* ── Filter data for team member (viewer) mode ─── */
  const isViewer = isReadOnly && !!viewerId;
  const viewerTxs = isViewer
    ? txs.filter(t =>
        t.person === viewerId ||
        t.transferFrom === viewerId || t.transferTo === viewerId ||
        t.creditReceiver === viewerId || t.creditSeller === viewerId ||
        t.ownerSender === viewerId || t.ownerReceiver === viewerId ||
        t.frSender === viewerId || t.frReceiver === viewerId ||
        t.employee === viewerId ||
        (t.payments?.some(p => p.receiver === viewerId))
      )
    : txs;
  const viewerPeople = isViewer
    ? people.filter(p => p.id === viewerId)
    : people;

  /* ── PWA install ─────────────────────────────────────────────────────
     The beforeinstallprompt event is captured in main.tsx BEFORE React
     mounts (stored on window.__pwaInstallPrompt). We read it here and
     also listen for the custom 'pwa-install-ready' event in case React
     mounts before the browser fires the prompt (rare but possible).
  ─────────────────────────────────────────────────────────────────── */
  useEffect(() => {
    // Check if already captured before we mounted
    if (window.__pwaInstallReady && window.__pwaInstallPrompt) {
      promptRef.current = window.__pwaInstallPrompt;
      setInstallReady(true);
    }
    const onReady = () => {
      if (window.__pwaInstallPrompt) {
        promptRef.current = window.__pwaInstallPrompt;
        setInstallReady(true);
      }
    };
    const onDone = () => { promptRef.current = null; setInstallReady(false); };
    window.addEventListener('pwa-install-ready', onReady);
    window.addEventListener('pwa-install-done', onDone);
    return () => {
      window.removeEventListener('pwa-install-ready', onReady);
      window.removeEventListener('pwa-install-done', onDone);
    };
  }, []);

  /* ── Service Worker ─────────────────────────────── */
  // NOTE: We register the SW but do NOT listen for RELOAD_PAGE messages.
  // The previous RELOAD_PAGE listener caused an infinite reload loop:
  // SW activates → sends RELOAD_PAGE → page reloads → SW activates again → loop.
  // The kill switch in index.html handles cache busting on version changes.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    // Determine SW URL based on deployment environment
    const onGhPages = window.location.pathname.startsWith('/flo');
    const swUrl = onGhPages ? '/flo/sw.js' : '/sw.js';
    const swScope = onGhPages ? '/flo/' : '/';

    navigator.serviceWorker.register(swUrl, { scope: swScope })
      .then(reg => {
        // If there is already a waiting SW, activate it now
        if (reg.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
        // When a new SW is found, activate it immediately
        reg.addEventListener('updatefound', () => {
          const newSW = reg.installing;
          if (!newSW) return;
          newSW.addEventListener('statechange', () => {
            if (newSW.state === 'installed') {
              newSW.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
      })
      .catch(err => console.warn('[SW] registration failed:', err));
  }, []);

  /* ── Init Firebase & load business registry ─────── */
  const initFirebase = useCallback(async () => {
    try {
      const { initializeApp, getApps } = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js' as any);
      const fs = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js' as any);
      const fa = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js' as any);
      fsRef.current = fs;
      authRef.current = fa;
      const app = getApps().length === 0 ? initializeApp(FB) : getApps()[0];
      dbRef.current = fs.getFirestore(app);
      const authInstance = fa.getAuth(app);
      authInstRef.current = authInstance;

      // Firebase remembering an email sign-in must never unlock the master area.
      // Master access is granted only after this session explicitly completes the PIN/email flow.
      fa.onAuthStateChanged(authInstance, () => {
        // Auth state is used by the sign-in form only; do not restore master access here.
      });

      // Listen to business registry
      const regRef = fs.doc(dbRef.current, REGISTRY_DOC[0], REGISTRY_DOC[1]);
      if (regUnsubRef.current) regUnsubRef.current();
      regUnsubRef.current = fs.onSnapshot(regRef, (snap: any) => {
        if (snap.exists()) {
          const data = snap.data();
          const list: BizRecord[] = data.businesses ?? [];
          setBusinesses(list);
        } else {
          setBusinesses([]);
        }
        setBizLoading(false);
      }, () => setBizLoading(false));

    } catch (e) {
      console.warn('[DB] Firebase failed:', e);
      setBizLoading(false);
    }
  }, []);

  useEffect(() => {
    initFirebase();
    return () => {
      if (regUnsubRef.current) regUnsubRef.current();
      if (bizUnsubRef.current) bizUnsubRef.current();
    };
  }, [initFirebase]);

  /* ── Auto-restore session ────────────────────────── */
  useEffect(() => {
    if (bizLoading) return;
    const s   = sessionStorage.getItem('cb_s');
    const bId = sessionStorage.getItem('cb_biz');
    // Never restore the master-admin screen on launch. It must be entered deliberately
    // through the hidden admin sign-in, even when Firebase has a remembered account.
    sessionStorage.removeItem('cb_master');
    if ((s === 'master' || s === 'view') && bId) {
      const biz = businesses.find(b => b.id === bId);
      if (biz) {
        setSelectedBiz(biz);
        unlockBiz(biz, s === 'master' ? 'master' : 'view');
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bizLoading]);

  /* ── Apply remote data ───────────────────────────── */
  const applyRemote = useCallback((r: any, bizId: string) => {
    const p = r.people ?? [];
    const ppl = Array.isArray(p) ? p : [];
    const withBiz = ppl.find((x: any) => x?.id === BIZ_ACCOUNT.id) ? ppl : [...ppl, BIZ_ACCOUNT];
    const rawTxs = r.txs ?? [];
    const t = sanitizeTxs(rawTxs);
    const c = r.currency ?? 'GHS';
    const remoteLessons = Array.isArray(r.operationalLessons) ? r.operationalLessons : [];
    const remoteVaccinations = Array.isArray(r.vaccinations) ? r.vaccinations : [];
    const remoteLookAheadTasks = Array.isArray(r.lookAheadTasks) ? r.lookAheadTasks : [];
    const remoteWeeklyFarmReports = Array.isArray(r.weeklyFarmReports) ? r.weeklyFarmReports : [];
    setPeople(withBiz); setTxs(t); setCurrency(c); setLessons(remoteLessons); setVaccinations(remoteVaccinations); setLookAheadTasks(remoteLookAheadTasks); setWeeklyFarmReports(remoteWeeklyFarmReports);
    setDbStatus('✅ Live sync active. Last update: ' + new Date().toLocaleTimeString());

    // Trigger feed usage prompt — once per biz+day per session
    const checkKey = bizId + '_' + new Date().toISOString().split('T')[0];
    if (feedCheckedRef.current !== checkKey) {
      feedCheckedRef.current = checkKey;
      // checkFeedPrompt disabled — feed usage is now logged manually via AddEntry → Feed Usage
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Subscribe to business data ──────────────────── */
  const subscribeToBiz = useCallback((biz: BizRecord) => {
    // If Firebase hasn't loaded yet, retry every 200ms until it's ready (max 10s)
    if (!dbRef.current || !fsRef.current) {
      const start = Date.now();
      const interval = setInterval(() => {
        if (dbRef.current && fsRef.current) {
          clearInterval(interval);
          subscribeToBiz(biz);
        } else if (Date.now() - start > 10000) {
          clearInterval(interval);
          setDbStatus('❌ Firebase not ready — please refresh.');
        }
      }, 200);
      return;
    }
    if (bizUnsubRef.current) bizUnsubRef.current();
    const [col, doc] = biz.fsDoc.split('/');
    const ref = fsRef.current.doc(dbRef.current, col, doc);
    bizUnsubRef.current = fsRef.current.onSnapshot(ref, (snap: any) => {
      if (!snap.exists()) {
        setPeople([BIZ_ACCOUNT]); setTxs([]); setCurrency('GHS'); setLessons([]); setVaccinations([]); setLookAheadTasks([]);
        setDbStatus('⚠️ No cloud data yet — add your first transaction!');
      } else {
        applyRemote(snap.data(), biz.id);
      }
    }, (err: any) => {
      console.warn('[DB]', err);
      setDbStatus('❌ Sync error: ' + err.code + ' — check your connection and refresh.');
    });
  }, [applyRemote]);

  /* ── DB sync (debounced write) ───────────────────── */
  const dbSync = useCallback((nextPeople: Person[], nextTxs: Transaction[], nextCurrency: string) => {
    if (!dbRef.current || !fsRef.current || !selectedBiz) return;
    clearTimeout(syncRef.current);
    syncRef.current = setTimeout(async () => {
      try {
        const ppl = Array.isArray(nextPeople) ? nextPeople : [];
        const withBiz = ppl.find(p => p.id === BIZ_ACCOUNT.id) ? ppl : [...ppl, BIZ_ACCOUNT];
        const [col, doc] = selectedBiz.fsDoc.split('/');
        const payload = stripUndefined({
          txs: nextTxs,
          people: withBiz,
          currency: nextCurrency,
          ts: Date.now(),
        });
        await fsRef.current.setDoc(
          fsRef.current.doc(dbRef.current, col, doc),
          payload,
          { merge: true }
        );
        setDbStatus('✅ Last sync: ' + new Date().toLocaleTimeString());
      } catch (e: any) {
        setDbStatus('❌ Sync failed: ' + e.message);
      }
    }, 800);
  }, [selectedBiz]);

  /* ── Operational lessons sync ───────────────────── */
  const saveOperationalLesson = useCallback(async (lesson: OperationalLesson) => {
    if (!guardWrite() || !dbRef.current || !fsRef.current || !selectedBiz) return;
    const next = [...lessons.filter(item => item.id !== lesson.id), lesson];
    setLessons(next);
    try {
      const [col, doc] = selectedBiz.fsDoc.split('/');
      await fsRef.current.setDoc(fsRef.current.doc(dbRef.current, col, doc), {
        operationalLessons: next,
        operationalLessonsUpdatedAt: Date.now(),
      }, { merge: true });
      setDbStatus('✅ Operational lessons synced: ' + new Date().toLocaleTimeString());
      showToast('Operational lesson saved', 'success');
    } catch (e: any) {
      setDbStatus('❌ Lesson sync failed: ' + e.message);
      showToast('Could not sync lesson', 'error');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessons, selectedBiz, isReadOnly]);

  const saveVaccination = useCallback(async (item: VaccinationRecord) => {
    if (!guardWrite() || !dbRef.current || !fsRef.current || !selectedBiz) return;
    const next = [...vaccinations.filter(x => x.id !== item.id), item]; setVaccinations(next);
    try { const [col, doc] = selectedBiz.fsDoc.split('/'); await fsRef.current.setDoc(fsRef.current.doc(dbRef.current, col, doc), { vaccinations: next, vaccinationsUpdatedAt: Date.now() }, { merge: true }); showToast('Vaccination saved', 'success'); } catch (e:any) { showToast('Could not sync vaccination', 'error'); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaccinations, selectedBiz, isReadOnly]);

  const saveLookAheadTask = useCallback(async (item: LookAheadTask) => {
    if (!guardWrite() || !dbRef.current || !fsRef.current || !selectedBiz) return;
    const next = [...lookAheadTasks.filter(x => x.id !== item.id), item]; setLookAheadTasks(next);
    try { const [col, doc] = selectedBiz.fsDoc.split('/'); await fsRef.current.setDoc(fsRef.current.doc(dbRef.current, col, doc), { lookAheadTasks: next, lookAheadTasksUpdatedAt: Date.now() }, { merge: true }); showToast('Look-ahead task saved', 'success'); } catch (e:any) { showToast('Could not sync look-ahead task', 'error'); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookAheadTasks, selectedBiz, isReadOnly]);

  const saveWeeklyFarmReport = useCallback(async (item: WeeklyFarmReport) => {
    if (!guardWrite() || !dbRef.current || !fsRef.current || !selectedBiz) return;
    const next = [...weeklyFarmReports.filter(x => x.id !== item.id), item]; setWeeklyFarmReports(next);
    try { const [col, doc] = selectedBiz.fsDoc.split('/'); await fsRef.current.setDoc(fsRef.current.doc(dbRef.current, col, doc), { weeklyFarmReports: next, weeklyFarmReportsUpdatedAt: Date.now() }, { merge: true }); showToast('Farmer report saved', 'success'); } catch (e:any) { showToast('Could not sync farmer report', 'error'); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [weeklyFarmReports, selectedBiz, isReadOnly]);

  /* ── Unlock a business ───────────────────────────── */
  const unlockBiz = useCallback((biz: BizRecord, mode: 'master' | 'view', vId?: string, vName?: string) => {
    setAppMode(mode);
    setScreen('app');
    if (vId) { setViewerId(vId); setViewerName(vName ?? null); }
    else { setViewerId(null); setViewerName(null); }
    subscribeToBiz(biz);
    sessionStorage.setItem('cb_s',   mode);
    sessionStorage.setItem('cb_biz', biz.id);
    if (vId) { sessionStorage.setItem('cb_viewer_id', vId); sessionStorage.setItem('cb_viewer_name', vName ?? ''); }
    else { sessionStorage.removeItem('cb_viewer_id'); sessionStorage.removeItem('cb_viewer_name'); }
  }, [subscribeToBiz]);

  const unlockBizView = useCallback((biz: BizRecord, personId: string, personName: string) => {
    unlockBiz(biz, 'view', personId, personName);
  }, [unlockBiz]);

  const lock = useCallback(() => {
    sessionStorage.clear();
    setScreen('selector');
    setAppMode('locked');
    setIsMasterAdmin(false);
    setViewerId(null); setViewerName(null);
    setSelectedBiz(null);
    setPeople([]); setTxs([]); setCurrency('GHS'); setLessons([]); setVaccinations([]); setLookAheadTasks([]);
    if (bizUnsubRef.current) bizUnsubRef.current();
  }, []);

  /* ── Guard write ─────────────────────────────────── */
  const guardWrite = (): boolean => {
    if (isReadOnly) { showToast('🔒 View-only mode', 'error'); return false; }
    return true;
  };

  /* ── Save business registry to Firestore ─────────── */
  const saveRegistry = useCallback(async (list: BizRecord[]) => {
    if (!dbRef.current || !fsRef.current) return;
    // Strip undefined values — Firestore rejects them
    const clean = list.map(b => {
      const obj: any = { ...b };
      Object.keys(obj).forEach(k => { if (obj[k] === undefined) delete obj[k]; });
      return obj;
    });
    const ref = fsRef.current.doc(dbRef.current, REGISTRY_DOC[0], REGISTRY_DOC[1]);
    await fsRef.current.setDoc(ref, { businesses: clean });
  }, []);

  /* ── Create business ─────────────────────────────── */
  const handleCreateBusiness = useCallback(async (name: string, masterPin: string, viewPin?: string) => {
    const masterHash = await sha256(masterPin);
    const id = 'biz_' + Date.now();
    const fsDoc = `cashbook/${id}`;
    const newBiz: any = {
      id, name, masterHash, fsDoc,
      hasViewAccess: !!viewPin,
      createdAt: Date.now(),
    };
    // Only add viewHash if a view PIN was provided — Firestore rejects undefined fields
    if (viewPin) {
      newBiz.viewHash = await sha256(viewPin);
    }
    const updated = [...businesses, newBiz];
    await saveRegistry(updated);
    showToast(`"${name}" created!`, 'success');
  }, [businesses, saveRegistry]);

  /* ── Reset PIN for a business ───────────────────── */
  const handleResetPin = useCallback(async (bizId: string, newMasterPin: string, newViewPin?: string) => {
    const biz = businesses.find(b => b.id === bizId);
    if (!biz) return;
    const masterHash = await sha256(newMasterPin);
    const updated = businesses.map(b => {
      if (b.id !== bizId) return b;
      const obj: any = { ...b, masterHash, hasViewAccess: !!newViewPin };
      if (newViewPin) {
        // viewHash will be set below after async sha256
        return obj;
      }
      delete obj.viewHash;
      return obj;
    });
    // Set viewHash async if needed
    if (newViewPin) {
      const viewHash = await sha256(newViewPin);
      const final = updated.map(b => b.id === bizId ? { ...b, viewHash } : b);
      await saveRegistry(final);
    } else {
      await saveRegistry(updated);
    }
    showToast('PIN reset for "' + biz.name + '"!', 'success');
  }, [businesses, saveRegistry]);

  /* ── Delete business ─────────────────────────────── */
  const handleDeleteBusiness = useCallback(async (bizId: string) => {
    const biz = businesses.find(b => b.id === bizId);
    if (!biz) return;
    // Delete Firestore data document
    if (dbRef.current && fsRef.current) {
      try {
        const [col, doc] = biz.fsDoc.split('/');
        await fsRef.current.deleteDoc(fsRef.current.doc(dbRef.current, col, doc));
      } catch (e) { console.warn('Delete data failed:', e); }
    }
    const updated = businesses.filter(b => b.id !== bizId);
    await saveRegistry(updated);
    showToast(`"${biz.name}" deleted`, 'success');
  }, [businesses, saveRegistry]);

  /* ── Rename business ────────────────────────────── */
  const handleRenameBusiness = useCallback(async (bizId: string, newName: string) => {
    const updated = businesses.map(b => b.id === bizId ? { ...b, name: newName } : b);
    await saveRegistry(updated);
    // If the currently open business is being renamed, update selectedBiz
    if (selectedBiz?.id === bizId) setSelectedBiz(prev => prev ? { ...prev, name: newName } : prev);
    showToast(`Renamed to "${newName}"`, 'success');
  }, [businesses, saveRegistry, selectedBiz]);

  /* ── Transactions ────────────────────────────────── */
  const saveTx = useCallback((tx: Transaction) => {
    if (!guardWrite()) return;
    setTxs(prev => {
      const next = [...prev, tx];
      // if (selectedBiz) ss(`cb_txs_${selectedBiz.id}`, next); // removed: Firebase is source of truth
      dbSync(people, next, currency);
      return next;
    });
    showToast('Transaction saved!', 'success');
    setActiveTab('ledger');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, currency, dbSync, isReadOnly]);

  const confirmDelete = useCallback(() => {
    setTxs(prev => {
      const next = prev.filter(t => t.id !== deleteModal.id);
      // if (selectedBiz) ss(`cb_txs_${selectedBiz.id}`, next); // removed: Firebase is source of truth
      dbSync(people, next, currency);
      return next;
    });
    setDeleteModal(s => ({ ...s, open: false }));
    showToast('Transaction deleted', 'success');
  }, [deleteModal.id, people, currency, dbSync]);

  const confirmEdit = useCallback((id: string, updates: Partial<Transaction>) => {
    setTxs(prev => {
      const next = prev.map(t => t.id === id ? { ...t, ...updates } : t);
      // if (selectedBiz) ss(`cb_txs_${selectedBiz.id}`, next); // removed: Firebase is source of truth
      dbSync(people, next, currency);
      return next;
    });
  }, [people, currency, dbSync]);

  /* ── Credit payment ──────────────────────────────── */
  const confirmPayment = useCallback((buyer: string, amount: number, date: string, receiver: string) => {
    const receiverName = people.find(p => p.id === receiver)?.name || receiver;
    const note = '';
    setTxs(prev => {
      const next = prev.map(t => {
        if (t.type !== 'credit') return t;
        const tBuyer = t.creditBuyer || 'Unknown';
        if (tBuyer !== buyer) return t;
        const alreadyPaid  = t.creditPaid  || 0;
        const total        = t.creditTotal || 0;
        const outstanding  = Math.max(0, total - alreadyPaid);
        if (outstanding <= 0) return t;
        const payAmt = Math.min(amount, outstanding);
        const newPayments = [
          ...(t.payments || []),
          { amount: payAmt, receiver, receiverName, date, note },
        ];
        const newPaid = alreadyPaid + payAmt;
        return {
          ...t,
          creditPaid: newPaid,
          creditReceiver: receiver,
          creditReceiverName: receiverName,
          payments: newPayments,
        };
      });
      // if (selectedBiz) ss(`cb_txs_${selectedBiz.id}`, next); // removed: Firebase is source of truth
      dbSync(people, next, currency);
      return next;
    });
    setPayModal(s => ({ ...s, open: false }));
    showToast('Payment recorded', 'success');
  }, [people, currency, dbSync]);

  /* ── Log Pickup (converts pickup → real credit sale) ── */
  const confirmPickup = useCallback((buyer: string, totalAmount: number, paidAmount: number, date: string, receiver: string, note: string) => {
    const receiverName = people.find(p => p.id === receiver)?.name || '';
    setTxs(prev => {
      const next = prev.map(t => {
        if (t.type !== 'credit') return t;
        if ((t.creditBuyer || 'Unknown') !== buyer) return t;
        if (!t.isPickup) return t;
        // Convert pickup → settled credit sale
        const newPayments = paidAmount > 0
          ? [{ amount: paidAmount, receiver, receiverName, date, note: note || 'Pickup payment' }]
          : [];
        return {
          ...t,
          isPickup: false,
          creditTotal: totalAmount,
          creditPaid: paidAmount,
          creditReceiver: paidAmount > 0 ? receiver : t.creditReceiver,
          creditReceiverName: paidAmount > 0 ? receiverName : t.creditReceiverName,
          payments: [...(t.payments || []), ...newPayments],
          date,
          desc: `Credit sale — ${buyer}`,
          note: note || t.note,
        };
      });
      dbSync(people, next, currency);
      return next;
    });
    setPickupModal(s => ({ ...s, open: false }));
    showToast('Pickup logged!', 'success');
  }, [people, currency, dbSync]);

  /* ── People ──────────────────────────────────────── */
  const addPerson = useCallback((name: string, role: string, color: string) => {
    if (!guardWrite()) return;
    const p: Person = { id: 'p_' + Date.now(), name, role, color };
    setPeople(prev => {
      const next = [...prev, p];
      // if (selectedBiz) ss(`cb_people_${selectedBiz.id}`, next); // removed: Firebase is source of truth
      dbSync(next, txs, currency);
      return next;
    });
    showToast('Person added', 'success');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs, currency, dbSync, isReadOnly]);

  const deletePerson = useCallback((id: string) => {
    if (!guardWrite()) return;
    if (id === BIZ_ACCOUNT.id) { showToast('Cannot delete Business Account', 'error'); return; }
    if (txs.some(t =>
      t.person === id || t.transferFrom === id || t.transferTo === id ||
      t.ownerSender === id || t.ownerReceiver === id || t.frSender === id ||
      t.frReceiver === id || t.creditSeller === id || t.creditReceiver === id
    )) { showToast('Cannot delete — person has transactions', 'error'); return; }
    setPeople(prev => {
      const next = prev.filter(p => p.id !== id);
      // if (selectedBiz) ss(`cb_people_${selectedBiz.id}`, next); // removed: Firebase is source of truth
      dbSync(next, txs, currency);
      return next;
    });
    showToast('Person removed', 'success');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [txs, currency, dbSync, isReadOnly]);

  /* ── Currency ────────────────────────────────────── */
  const saveCurrency = useCallback((c: string) => {
    if (!guardWrite()) return;
    setCurrency(c);
    // if (selectedBiz) ss(`cb_currency_${selectedBiz.id}`, c); // removed: Firebase is source of truth
    dbSync(people, txs, c);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [people, txs, dbSync, isReadOnly]);

  /* ── Cloud pull / push ───────────────────────────── */
  /* ── Feed daily prompt logic ────────────────────── */
  const feedPromptKey = (bizId: string, date: string) => `feed_done_${bizId}_${date}`;
  const todayStr = () => new Date().toISOString().split('T')[0];

  const checkFeedPrompt = (bizId: string, currentTxs: Transaction[]) => {
    if (!bizId) return;
    const today = todayStr();
    if (localStorage.getItem(feedPromptKey(bizId, today)) === 'done') return;

    const feedPurchases = currentTxs.filter(
      t => t.type === 'expense' && t.cat === 'Feed' && (t.feedBags ?? 0) > 0
    );
    if (feedPurchases.length === 0) return; // no feed data yet, don't prompt

    const feedDates = feedPurchases.map(t => t.date).sort().reverse();
    let missedDays = 0;
    let targetDate = today;

    const lastDate = feedDates[0];
    const last = new Date(lastDate + 'T00:00:00');
    const now  = new Date(today   + 'T00:00:00');
    const diffDays = Math.floor((now.getTime() - last.getTime()) / (1000 * 60 * 60 * 24));
    missedDays = Math.max(0, diffDays - 1);
    if (missedDays > 0) {
      const missedDate = new Date(last.getTime() + 86400000);
      targetDate = missedDate.toISOString().split('T')[0];
    }

    setTimeout(() => {
      setFeedPrompt({ open: true, targetDate, missedDays });
    }, 1200);
  };

  const handleFeedUsageSave = (bags: number, date: string) => {
    const bizId = selectedBiz?.id ?? '';
    const today = todayStr();
    const firstPerson = people.find((p: Person) => !p.role?.toLowerCase().includes('owner'))?.id || 'biz';
    const tx: any = {
      id: 'tx_' + Date.now(),
      ts: Date.now(),
      type: 'expense',
      amount: 0,
      person: firstPerson,
      date,
      cat: 'Feed',
      feedBags: -bags,
      desc: `Feed usage — ${bags} bag${bags !== 1 ? 's' : ''} used`,
      note: 'Daily feed usage log',
    };

    setTxs((prev: Transaction[]) => {
      const next = [...prev, tx];
      dbSync(people, next, currency);
      return next;
    });

    showToast(`🌾 ${bags} bag${bags !== 1 ? 's' : ''} of feed logged`, 'success');
    if (bizId) localStorage.setItem(feedPromptKey(bizId, today), 'done');
    setFeedPrompt({ open: false, targetDate: '', missedDays: 0 });

    // Auto-feed-prompt disabled — users log feed usage manually now
  };

  const handleFeedPromptDismiss = () => {
    setFeedPrompt({ open: false, targetDate: '', missedDays: 0 });
  };

  /* ── Cloud pull / push ───────────────────────────── */
  const manualPull = async () => {
    if (!dbRef.current || !fsRef.current || !selectedBiz) { showToast('Not connected', 'error'); return; }
    showToast('Pulling…', 'info');
    const [col, doc] = selectedBiz.fsDoc.split('/');
    const s = await fsRef.current.getDoc(fsRef.current.doc(dbRef.current, col, doc));
    
    if (s.exists()) { applyRemote(s.data(), selectedBiz?.id ?? ''); showToast('Pulled from cloud', 'success'); }
    else showToast('No cloud data', 'info');
  };

  const manualPush = async () => {
    if (!dbRef.current || !fsRef.current || !selectedBiz) { showToast('Not connected', 'error'); return; }
    showToast('Pushing…', 'info');
    try {
      const [col, doc] = selectedBiz.fsDoc.split('/');
      await fsRef.current.setDoc(fsRef.current.doc(dbRef.current, col, doc), stripUndefined({ txs, people, currency, ts: Date.now() }), { merge: true });
      
      showToast('Pushed to cloud', 'success');
      setDbStatus('✅ Pushed: ' + new Date().toLocaleTimeString());
    } catch (e: any) {  showToast('Push failed', 'error'); }
  };

  /* ── Clear all ───────────────────────────────────── */
  const executeFullClear = useCallback(() => {
    const emptyTxs: Transaction[] = [];
    const peopleWithBiz: Person[] = [BIZ_ACCOUNT as any];
    setPeople(peopleWithBiz); setTxs(emptyTxs); setCurrency('GHS');
    // Firebase-only: no localStorage writes
    dbSync(peopleWithBiz, emptyTxs, 'GHS');
    showToast('All data cleared', 'success');
  }, [dbSync]);

  /* ── Tab switch ──────────────────────────────────── */
  const handleTab = (tab: Tab) => {
    setActiveTab(tab);
  };

  const openAdd = () => {
    setAddInitType('income');
    setIsAddOpen(true);
  };

  const handlePersonFilter = (pid: string) => {
    setPersonFilterForLedger(pid);
    setActiveTab('ledger');
  };

  /* ── Export / Import ─────────────────────────────── */
  const exportData = () => {
    const payload = { people, txs, currency };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'cashbook-export.json'; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };

  const importData = (file: File | null) => {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const obj = JSON.parse(String(fr.result || '{}'));
        if (obj.people && obj.txs) {
          const ppl = Array.isArray(obj.people) ? obj.people : [];
          const withBiz = ppl.find((x: any) => x?.id === BIZ_ACCOUNT.id) ? ppl : [...ppl, BIZ_ACCOUNT];
          const cleanTxs = sanitizeTxs(obj.txs);
          setPeople(withBiz); setTxs(cleanTxs); setCurrency(obj.currency || 'GHS');
          // Firebase-only: no localStorage writes
          dbSync(withBiz, cleanTxs, obj.currency || 'GHS');
          showToast('Imported data', 'success');
        } else showToast('Invalid import file', 'error');
      } catch { showToast('Import failed', 'error'); }
    };
    fr.readAsText(file);
  };

  /* ── Master-level biz data ops (by bizId) ──────────── */
  const masterExport = useCallback((bizId: string) => {
    if (selectedBiz?.id === bizId) { exportData(); return; }
    showToast('Open that business first to export its data.', 'info');
  }, [selectedBiz, exportData]);

  const masterImport = useCallback((bizId: string, file: File) => {
    if (selectedBiz?.id === bizId) { importData(file); return; }
    showToast('Open that business first to import data.', 'info');
  }, [selectedBiz, importData]);

  const masterClearData = useCallback((bizId: string) => {
    if (selectedBiz?.id === bizId) { executeFullClear(); return; }
    showToast('Open that business first to clear its data.', 'info');
  }, [selectedBiz, executeFullClear]);

  const masterPull = useCallback((bizId: string) => {
    if (selectedBiz?.id === bizId) { manualPull(); return; }
    showToast('Open that business first to pull data.', 'info');
  }, [selectedBiz, manualPull]);

  const masterPush = useCallback((bizId: string) => {
    if (selectedBiz?.id === bizId) { manualPush(); return; }
    showToast('Open that business first to push data.', 'info');
  }, [selectedBiz, manualPush]);

  /* ── Fetch people for a business (admin only, for team PIN setup) ── */
  const onFetchPeople = useCallback(async (bizId: string): Promise<Person[]> => {
    if (!dbRef.current || !fsRef.current) return [];
    const biz = businesses.find(b => b.id === bizId);
    if (!biz) return [];
    try {
      const [col, doc] = biz.fsDoc.split('/');
      const s = await fsRef.current.getDoc(fsRef.current.doc(dbRef.current, col, doc));
      if (s.exists()) {
        const data = s.data();
        const ppl = Array.isArray(data.people) ? data.people : [];
        return ppl.filter((p: Person) => {
          const r = (p.role || '').toLowerCase();
          return !r.includes('owner') && p.id !== 'biz';
        });
      }
    } catch (e) { console.warn('[FetchPeople]', e); }
    return [];
  }, [businesses]);

  /* ── Save view users (team member PINs) to registry ── */
  const onSaveViewUsers = useCallback(async (bizId: string, viewUsers: ViewUser[]) => {
    const updated = businesses.map(b => b.id === bizId ? { ...b, viewUsers: viewUsers.length > 0 ? viewUsers : undefined } : b);
    // Also strip viewUsers if empty
    const clean = updated.map(b => {
      const obj: any = { ...b };
      if (!obj.viewUsers) delete obj.viewUsers;
      Object.keys(obj).forEach(k => { if (obj[k] === undefined) delete obj[k]; });
      return obj;
    });
    await saveRegistry(clean);
    showToast('Team member access updated', 'success');
  }, [businesses, saveRegistry]);

  /* ════════════════════════════════════════════════
     RENDER
  ════════════════════════════════════════════════ */

  /* Loading state while registry loads — show white screen with logo only (no blue screen) */
  if (bizLoading) {
    return (
      <div style={{
        position: 'fixed', inset: 0, background: 'linear-gradient(180deg, #F2F4F9 0%, #E8ECF5 100%)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        fontFamily: 'Plus Jakarta Sans, sans-serif',
      }}>
        <div onClick={() => {}} style={{
          width: 80, height: 80, borderRadius: 26,
          background: 'linear-gradient(145deg, #0D1B6E 0%, #2A4FCF 50%, #6B8FFF 100%)',
          boxShadow: '0 10px 40px rgba(13,27,110,0.4), 0 0 0 1px rgba(255,255,255,0.1)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: '2.4rem', marginBottom: 22,
        }}>💰</div>
        <div style={{ fontSize: '2rem', fontWeight: 800, letterSpacing: '-0.04em', marginBottom: 4, fontFamily: 'Plus Jakarta Sans, sans-serif', color: '#0A0F1F' }}>Flo<span style={{ color: '#00D9F0' }}>HQ</span></div>
        <div style={{ fontSize: '0.68rem', color: '#5A5F7A', fontWeight: 600, letterSpacing: '0.16em', textTransform: 'uppercase', marginBottom: 24 }}>Farm Expense Tracker</div>
        <div style={{ fontSize: '0.75rem', color: '#7A8FC4' }}>Loading…</div>
        <ToastContainer />
      </div>
    );
  }

  /* Business selector / master admin */
  if (screen === 'selector') {
    return (
      <>
        <BusinessSelector
          businesses={businesses}
          isMasterAdmin={isMasterAdmin}
          authRef={authRef}
          authInst={authInstRef}
          onMasterAdmin={() => {
            setIsMasterAdmin(true);
            sessionStorage.setItem('cb_master', '1');
          }}
          onLogoutMasterAdmin={() => {
            setIsMasterAdmin(false);
            sessionStorage.removeItem('cb_master');
            // Sign out from Firebase Auth too
            if (authRef.current && authInstRef.current) {
              authRef.current.signOut(authInstRef.current).catch(() => {});
            }
          }}
          onSelectBusiness={(biz) => {
            setSelectedBiz(biz);
            setScreen('pin');
          }}
          onCreateBusiness={handleCreateBusiness}
          onDeleteBusiness={handleDeleteBusiness}
          onResetPin={handleResetPin}
          onRenameBusiness={handleRenameBusiness}
          onExport={masterExport}
          onImport={masterImport}
          onClearData={masterClearData}
          onPull={masterPull}
          onPush={masterPush}
          onFetchPeople={onFetchPeople}
          onSaveViewUsers={onSaveViewUsers}
        />
        <ToastContainer />
      </>
    );
  }

  /* PIN screen */
  if (screen === 'pin' && selectedBiz) {
    return (
      <>
        <PinScreen
          businessId={selectedBiz.id}
          businessName={selectedBiz.name}
          masterHash={selectedBiz.masterHash}
          viewHash={selectedBiz.viewHash}
          viewUsers={selectedBiz.viewUsers}
          onUnlock={(mode) => unlockBiz(selectedBiz, mode)}
          onUnlockView={(personId, personName) => unlockBizView(selectedBiz, personId, personName)}
          onBack={() => setScreen('selector')}
        />
        <ToastContainer />
      </>
    );
  }

  /* Main app */
  return (
    <div style={{
      position: 'fixed', inset: 0, background: '#FAFBFE',
      display: 'flex', flexDirection: 'column',
      fontFamily: "'Plus Jakarta Sans', sans-serif", overflowX: 'hidden',
    }}>
      <style>{globalCss}</style>
      <div className="app-container">
        <ToastContainer />

        <AppHeader
          appMode={appMode}
          installReady={installReady}
          activeTab={activeTab}
          viewerId={viewerId ?? undefined}
          onLock={lock}
          onInstall={async () => {
            const p = promptRef.current;
            if (!p) { showToast('Open your browser menu to install', 'info'); return; }
            try {
              p.prompt();
              const choice = await p.userChoice;
              if (choice?.outcome === 'accepted') {
                showToast('✅ FloHQ installed!', 'success');
                window.__pwaInstallPrompt = undefined;
                window.__pwaInstallReady = false;
              } else {
                showToast('Installation cancelled', 'info');
              }
            } catch (e) { console.warn('[Install]', e); }
            promptRef.current = null; setInstallReady(false);
          }}
          onTab={handleTab}
        />

        <div style={{ flex: 1, overflowY: 'auto', WebkitOverflowScrolling: 'touch' as any }}>
          {activeTab === 'dashboard' && (
            <Dashboard
              txs={isViewer ? viewerTxs : txs}
              people={isViewer ? viewerPeople : people}
              currency={currency}
              businessName={selectedBiz?.name}
              viewerId={viewerId ?? undefined}
              onPersonFilter={handlePersonFilter}
              onEdit={tx => { if (!guardWrite()) return; setEditModal({ open: true, tx }); }}
              onDelete={(id, desc) => { if (!guardWrite()) return; setDeleteModal({ open: true, id, desc }); }}
              balanceHidden={balanceHidden}
              onToggleHidden={() => setBalanceHidden(h => !h)}
              onQuickAdd={(type) => { if (!guardWrite()) return; setAddInitType(type); setIsAddOpen(true); }}
              lessons={lessons}
              onOpenOperations={() => setActiveTab('operations')}
            />
          )}
          {activeTab === 'ledger' && (
            <LedgerTab
              businessName={selectedBiz?.name ?? ''}
              txs={isViewer ? viewerTxs : txs}
              people={isViewer ? viewerPeople : people}
              currency={currency}
              initialPersonFilter={isViewer ? (viewerId ?? 'all') : personFilterForLedger}
              isReadOnly={isReadOnly}
              viewerId={viewerId ?? undefined}
              onEdit={tx => { if (!guardWrite()) return; setEditModal({ open: true, tx }); }}
              onDelete={(id, desc) => { if (!guardWrite()) return; setDeleteModal({ open: true, id, desc }); }}
            />
          )}
          {activeTab === 'operations' && (
            <PlanningTab lessons={lessons} onSaveLesson={saveOperationalLesson} vaccinations={vaccinations} onSaveVaccination={saveVaccination} tasks={lookAheadTasks} onSaveTask={saveLookAheadTask} reports={weeklyFarmReports} onSaveReport={saveWeeklyFarmReport} isReadOnly={isReadOnly} />
          )}
          {activeTab === 'credit' && (
            <CreditTab
              txs={txs} people={people} currency={currency}
              isReadOnly={isReadOnly}
              onPayment={buyer => { if (!guardWrite()) return; setPayModal({ open: true, buyer }); }}
              onPickup={(buyer, pickupDate) => { if (!guardWrite()) return; setPickupModal({ open: true, buyer, pickupDate }); }}
              onEdit={tx => { if (!guardWrite()) return; setEditModal({ open: true, tx }); }}
              onDelete={(id, desc) => { if (!guardWrite()) return; setDeleteModal({ open: true, id, desc }); }}
            />
          )}
          {activeTab === 'people' && (
            <PeopleTab
              people={people} txs={txs} currency={currency} isReadOnly={isReadOnly}
              onAdd={addPerson} onDelete={deletePerson}
            />
          )}
          {activeTab === 'report' && (
            <ReportTab businessId={selectedBiz?.id} txs={txs} people={people} currency={currency} businessName={selectedBiz?.name ?? ''} />
          )}
          {activeTab === 'settings' && (
            <SettingsTab
              currency={currency}
              businessName={selectedBiz?.name ?? ''}
              dbStatus={dbStatus}
              onSaveCurrency={saveCurrency}
              onSaveBusinessName={() => {}} // name is managed via master admin
              onPull={manualPull}
              onPush={manualPush}
            />
          )}
        </div>

        <BottomNav
          activeTab={activeTab}
          appMode={appMode}
          viewerId={viewerId ?? undefined}
          onTab={handleTab}
          onAdd={openAdd}
          fabActive={isAddOpen}
        />

        <AddEntrySheet
          open={isAddOpen}
          onClose={() => setIsAddOpen(false)}
          people={people}
          currency={currency}
          initialType={addInitType}
          txs={txs}
          onSave={saveTx}
          isReadOnly={isReadOnly}
        />

        <DeleteModal
          open={deleteModal.open}
          desc={deleteModal.desc}
          onConfirm={confirmDelete}
          onClose={() => setDeleteModal(s => ({ ...s, open: false }))}
        />
        <EditModal
          open={editModal.open}
          tx={editModal.tx}
          people={people}
          currency={currency}
          onSave={confirmEdit}
          onClose={() => setEditModal({ open: false, tx: null })}
        />
        <PaymentModal
          open={payModal.open}
          buyer={payModal.buyer}
          outstanding={(() => {
            const buyer = payModal.buyer;
            let total = 0, paid = 0;
            txs.filter(t => t.type === 'credit' && (t.creditBuyer || 'Unknown') === buyer)
               .forEach(t => { total += t.creditTotal || 0; paid += t.creditPaid || 0; });
            return Math.max(0, total - paid);
          })()}
          people={people}
          currency={currency}
          onApply={(amount, date, receiver) => confirmPayment(payModal.buyer, amount, date, receiver)}
          onClose={() => setPayModal(s => ({ ...s, open: false }))}
        />
        <PickupModal
          open={pickupModal.open}
          buyer={pickupModal.buyer}
          pickupDate={pickupModal.pickupDate}
          people={people}
          currency={currency}
          onApply={(totalAmount, paidAmount, date, receiver, note) => confirmPickup(pickupModal.buyer, totalAmount, paidAmount, date, receiver, note)}
          onClose={() => setPickupModal(s => ({ ...s, open: false }))}
        />
        <ClearModal
          open={clearModal}
          onConfirm={() => { executeFullClear(); setClearModal(false); }}
          onClose={() => setClearModal(false)}
        />

        <FeedUsageModal
          open={feedPrompt.open}
          targetDate={feedPrompt.targetDate}
          missedDays={feedPrompt.missedDays}
          onSave={handleFeedUsageSave}
          onDismiss={handleFeedPromptDismiss}
        />
      </div>
    </div>
  );
}

const globalCss = `
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  body { margin: 0; overflow: hidden; }
  .app-container {
    width: 100%; height: 100%;
    display: flex; flex-direction: column;
    max-width: 480px; margin: 0 auto;
    box-shadow: 0 0 60px rgba(13,27,110,0.06);
    position: relative; overflow: hidden;
  }
  ::-webkit-scrollbar { width: 3px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { background: rgba(61,107,223,0.25); border-radius: 10px; }
`;


