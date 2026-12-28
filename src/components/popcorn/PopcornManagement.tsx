import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Truck,
  Scale,
  DollarSign,
  TrendingUp,
  Plus,
  Trash2,
  Edit2,
  Search,
  Printer,
  RotateCcw,
  CheckCircle2,
  Lock,
  Unlock,
  Clock,
  MapPin,
  User,
  Phone,
  Settings,
  Coins,
  Globe2,
  Copy,
  Check,
  X,
  FileSpreadsheet,
  Split,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Layers,
  ArrowRightLeft,
  UserCheck,
  ArrowRight,
  Database,
  Cloud,
  RefreshCw,
  AlertTriangle,
  Wifi,
  WifiOff,
  Send,
} from 'lucide-react';
import {
  PopcornStoreState,
  PopcornTransaction,
  PopcornTruck,
  PopcornExpense,
  PopcornShipmentConfig,
} from '../../types/popcorn';
import {
  loadLocalPopcornStore,
  saveLocalPopcornStore,
  syncPopcornStoreToCloud,
  subscribeToCloudPopcornStore,
  saveTransactionToCloud,
  deleteTransactionFromCloud,
  subscribeToCloudTransactions,
  deleteTransactionFromStore,
  unmarkDeletedTransactionId,
  testPopcornDatabaseConnection,
  PopcornDbStatus,
  DEFAULT_TRANSACTION,
  loadLocalTruckSenders,
  saveTruckSenderToCloud,
  subscribeToCloudTruckSenders,
  loadLocalExpenseRecipients,
  saveExpenseRecipientToCloud,
  subscribeToCloudExpenseRecipients,
  normalizeSenderName,
  dedupeSenders,
} from '../../services/popcornStorage';
import {
  formatUSD,
  formatNumber,
  roundPrecision,
  sumExactDecimals,
  subtractExactDecimals,
  formatExactTonnage,
  playSound,
} from '../../utils/formatters';
import { exportPopcornToExcel, exportTrucksToExcel, exportExpensesToExcel } from '../../utils/excelExport';
import { TiltCard } from '../common/TiltCard';
import { AIChatWidget } from '../ai/AIChatWidget';
import confetti from 'canvas-confetti';

export const PopcornManagement: React.FC = () => {
  // Multi-Transaction Store State
  const [store, setStore] = useState<PopcornStoreState>(() => loadLocalPopcornStore());
  const [isCloudSyncing, setIsCloudSyncing] = useState<boolean>(false);
  const [copiedSummary, setCopiedSummary] = useState<boolean>(false);

  // Active Transaction ID (null = prompts user with transaction selection screen)
  const [selectedTransactionId, setSelectedTransactionId] = useState<string | null>(null);
  const [transactionSearchQuery, setTransactionSearchQuery] = useState<string>('');

  // Active Transaction Resolver
  const activeTransaction = useMemo(() => {
    if (!selectedTransactionId) return null;
    return store.transactions.find((t) => t.id === selectedTransactionId) || null;
  }, [store.transactions, selectedTransactionId]);

  // Safe fallback transaction to ensure hooks calculate without crashing
  const safeTransaction: PopcornTransaction = useMemo(() => {
    return activeTransaction || store.transactions[0] || DEFAULT_TRANSACTION;
  }, [activeTransaction, store.transactions]);

  // Filtered transactions for the selection screen
  const filteredTransactions = useMemo(() => {
    if (!transactionSearchQuery.trim()) return store.transactions;
    const q = transactionSearchQuery.toLowerCase();
    return store.transactions.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.config?.originCountry?.toLowerCase().includes(q) ||
        t.config?.destinationCity?.toLowerCase().includes(q) ||
        (t.config?.hasPartner && t.config?.partnerName?.toLowerCase().includes(q))
    );
  }, [store.transactions, transactionSearchQuery]);

  // Filters & Tabs for Active Transaction
  const [truckSearch, setTruckSearch] = useState<string>('');
  const [isTruckSectionOpen, setIsTruckSectionOpen] = useState<boolean>(false);
  const [isExpenseSectionOpen, setIsExpenseSectionOpen] = useState<boolean>(false);
  const [activeExpenseTab, setActiveExpenseTab] = useState<'all' | 'iran' | 'iraq'>('all');

  // Modals State
  const [isNewTransactionModalOpen, setIsNewTransactionModalOpen] = useState<boolean>(false);
  const [isEditTransactionModalOpen, setIsEditTransactionModalOpen] = useState<boolean>(false);
  const [transactionToDelete, setTransactionToDelete] = useState<PopcornTransaction | null>(null);
  const [isDeletingTransaction, setIsDeletingTransaction] = useState<boolean>(false);
  const [isCreatingTransaction, setIsCreatingTransaction] = useState<boolean>(false);

  // Toast notification state for explicit error, success and warning feedback
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info' | 'warning'; message: string } | null>(null);
  const showToast = (message: string, type: 'success' | 'error' | 'info' | 'warning' = 'info') => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((cur) => (cur?.message === message ? null : cur));
    }, 4500);
  };

  // Database Connectivity Status
  const [dbStatus, setDbStatus] = useState<'connected' | 'syncing' | 'offline' | 'from_cache'>('syncing');
  const [dbLatency, setDbLatency] = useState<number | null>(null);
  const [lastSyncedTime, setLastSyncedTime] = useState<string>('');
  const [dbErrorMessage, setDbErrorMessage] = useState<string>('');
  const [isDbModalOpen, setIsDbModalOpen] = useState<boolean>(false);
  const [isTestingDb, setIsTestingDb] = useState<boolean>(false);

  const [isTruckModalOpen, setIsTruckModalOpen] = useState<boolean>(false);
  const [editingTruck, setEditingTruck] = useState<PopcornTruck | null>(null);
  const [truckToDelete, setTruckToDelete] = useState<PopcornTruck | null>(null);

  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState<boolean>(false);
  const [editingExpense, setEditingExpense] = useState<PopcornExpense | null>(null);
  const [expenseToDelete, setExpenseToDelete] = useState<PopcornExpense | null>(null);

  const [isExportOptionsModalOpen, setIsExportOptionsModalOpen] = useState<boolean>(false);

  // Form: Create New Transaction
  const [newTransactionForm, setNewTransactionForm] = useState({
    name: '',
    totalTons: '',
    buyPricePerTonUSD: '',
    sellingPricePerTonUSD: '',
    originCountry: '',
    destinationCity: '',
    hasPartner: false,
    partnerName: '',
    partnerSharePercent: '50',
    exchangeRateIQD: '',
    notes: '',
  });

  // Form: Edit Current Transaction
  const [editTransactionForm, setEditTransactionForm] = useState<PopcornShipmentConfig>(
    safeTransaction.config
  );
  const [editTransactionName, setEditTransactionName] = useState<string>(safeTransaction.name);

  // Sync edit form whenever active transaction switches
  useEffect(() => {
    if (activeTransaction) {
      setEditTransactionForm(activeTransaction.config);
      setEditTransactionName(activeTransaction.name);
    }
  }, [activeTransaction?.id, activeTransaction?.name]);

  // Strict Read-Only Lock State for Completed Transactions
  const [isEditingUnlocked, setIsEditingUnlocked] = useState(false);

  // Whenever active transaction changes, ensure completed transactions open locked by default
  useEffect(() => {
    setIsEditingUnlocked(false);
    setSelectedRecipientFilter('');
  }, [activeTransaction?.id, selectedTransactionId]);

  // Form: Truck
  const [truckForm, setTruckForm] = useState({
    plateNumber: '',
    tonsCarried: '',
    driverName: '',
    sentBy: '',
    destination: '',
    dispatchDate: new Date().toISOString().split('T')[0],
    notes: '',
  });

  // Auto-remembered Truck Senders ("نێردراوە لەلایەن") synced via Firestore
  const [savedTruckSenders, setSavedTruckSenders] = useState<string[]>(() => loadLocalTruckSenders());
  const [isSenderDropdownOpen, setIsSenderDropdownOpen] = useState(false);
  const [senderHighlightIndex, setSenderHighlightIndex] = useState(-1);
  const senderComboboxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (senderComboboxRef.current && !senderComboboxRef.current.contains(event.target as Node)) {
        setIsSenderDropdownOpen(false);
        setSenderHighlightIndex(-1);
      }
      if (recipientComboboxRef.current && !recipientComboboxRef.current.contains(event.target as Node)) {
        setIsRecipientDropdownOpen(false);
        setRecipientHighlightIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Auto-remembered Expense Recipients ("نێردراوە بۆ کێ؟") synced via Firestore
  const [savedExpenseRecipients, setSavedExpenseRecipients] = useState<string[]>(() =>
    loadLocalExpenseRecipients()
  );
  const [isRecipientDropdownOpen, setIsRecipientDropdownOpen] = useState(false);
  const [recipientHighlightIndex, setRecipientHighlightIndex] = useState(-1);
  const [selectedRecipientFilter, setSelectedRecipientFilter] = useState<string>('');
  const recipientComboboxRef = useRef<HTMLDivElement>(null);

  // Form: Expense
  const [expenseForm, setExpenseForm] = useState({
    region: 'iran' as 'iran' | 'iraq',
    title: '',
    category: '',
    amountUSD: '',
    amountLocal: '',
    exchangeRate: '',
    date: new Date().toISOString().split('T')[0],
    paidBy: 'me' as 'me' | 'partner' | 'shared',
    sentTo: '',
    notes: '',
  });

  // Real-time Cloud Synchronization & Diagnostic Ping
  useEffect(() => {
    // Initial quick test
    testPopcornDatabaseConnection().then((res) => {
      setDbLatency(res.latencyMs);
      setDbStatus(res.connected ? (res.fromCache ? 'from_cache' : 'connected') : 'offline');
      if (res.lastSyncedAt) {
        try {
          setLastSyncedTime(new Date(res.lastSyncedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
        } catch {}
      }
      if (res.error) setDbErrorMessage(res.error);
    });

    const unsubscribe = subscribeToCloudTransactions(
      (transactions) => {
        setStore((prev) => ({
          ...prev,
          transactions,
          lastSyncedAt: new Date().toISOString(),
        }));
      },
      (error) => {
        showToast(`هەڵە لە هاوکاتکردنی داتابەیس: ${error.message}`, 'error');
      },
      (status) => {
        setDbStatus(status.connected ? (status.fromCache ? 'from_cache' : 'connected') : 'offline');
        if (status.latencyMs > 0) setDbLatency(status.latencyMs);
        if (status.lastSyncedAt) {
          try {
            setLastSyncedTime(new Date(status.lastSyncedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
          } catch {}
        }
        if (status.error) {
          setDbErrorMessage(status.error);
        } else {
          setDbErrorMessage('');
        }
      }
    );

    const handleOnline = () => {
      setDbStatus('syncing');
      testPopcornDatabaseConnection().then((res) => {
        setDbLatency(res.latencyMs);
        setDbStatus(res.connected ? (res.fromCache ? 'from_cache' : 'connected') : 'offline');
      });
    };
    const handleOffline = () => {
      setDbStatus('offline');
    };

    const unsubscribeSenders = subscribeToCloudTruckSenders((senders) => {
      setSavedTruckSenders(senders);
    });

    const unsubscribeRecipients = subscribeToCloudExpenseRecipients((recipients) => {
      setSavedExpenseRecipients(recipients);
    });

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubscribe();
      unsubscribeSenders();
      unsubscribeRecipients();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const handleTestConnection = async () => {
    setIsTestingDb(true);
    try {
      const res = await testPopcornDatabaseConnection();
      setDbLatency(res.latencyMs);
      if (res.connected) {
        setDbStatus(res.fromCache ? 'from_cache' : 'connected');
        if (res.lastSyncedAt) {
          try {
            setLastSyncedTime(new Date(res.lastSyncedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }));
          } catch {}
        }
        setDbErrorMessage('');
        playSound('success');
      } else {
        setDbStatus('offline');
        setDbErrorMessage(res.error || 'پەیوەندی بەستن سەرکەوتوو نەبوو');
        playSound('error');
      }
    } catch (e: any) {
      setDbStatus('offline');
      setDbErrorMessage(e?.message || 'هەڵەی نەزانراو');
      playSound('error');
    } finally {
      setIsTestingDb(false);
    }
  };

  const handleForceCloudSync = async () => {
    setIsTestingDb(true);
    setIsCloudSyncing(true);
    try {
      const ok = await syncPopcornStoreToCloud(store);
      if (ok) {
        await handleTestConnection();
        playSound('success');
      } else {
        playSound('error');
      }
    } finally {
      setIsTestingDb(false);
      setIsCloudSyncing(false);
    }
  };

  // Save changes locally and sync with Firestore
  const persistStore = (updatedStore: PopcornStoreState) => {
    setStore(updatedStore);
    saveLocalPopcornStore(updatedStore);
    setIsCloudSyncing(true);
    syncPopcornStoreToCloud(updatedStore).finally(() => setIsCloudSyncing(false));
  };

  // Helper to mutate the active transaction inside the store and save directly to Firestore
  const updateActiveTransaction = async (updater: (current: PopcornTransaction) => PopcornTransaction) => {
    if (!activeTransaction) return;
    const updated: PopcornTransaction = {
      ...updater(activeTransaction),
      updatedAt: new Date().toISOString(),
    };

    setStore((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => (t.id === updated.id ? updated : t)),
    }));

    try {
      setIsCloudSyncing(true);
      await saveTransactionToCloud(updated);
    } catch (err: any) {
      console.error('Failed to update deal in Firestore:', err);
      showToast(`هەڵە لە نوێکردنەوە لە داتابەیس: ${err?.message || 'پەیوەندی نییە'}`, 'error');
    } finally {
      setIsCloudSyncing(false);
    }
  };

  // Toggle transaction status between 'active' and 'completed' (persisted to Firestore)
  const handleToggleTransactionStatus = async () => {
    if (!activeTransaction) return;
    const isCurrentlyCompleted = activeTransaction.status === 'completed';
    const newStatus: 'active' | 'completed' = isCurrentlyCompleted ? 'active' : 'completed';

    await updateActiveTransaction((curr) => ({
      ...curr,
      status: newStatus,
      completedAt: newStatus === 'completed' ? new Date().toISOString() : undefined,
    }));

    if (newStatus === 'completed') {
      setIsEditingUnlocked(false);
      playSound('success');
      showToast('مامەڵەکە بە سەرکەوتوویی وەک تەواوکراو دیاریکرا و قفڵ کرا', 'success');
    } else {
      setIsEditingUnlocked(true);
      playSound('click');
      showToast('مامەڵەکە بۆ دۆخی چالاک (Active) گەڕێندرایەوە و کرایەوە', 'info');
    }
  };

  // Toggle edit lock state for completed transaction
  const handleToggleEditLock = () => {
    if (isLocked) {
      // User clicks "🔓 کردنەوەی مامەڵە بۆ دەستکاریکردن"
      setIsEditingUnlocked(true);
      playSound('click');
      showToast('دۆخی دەستکاریکردن کارایە: دەتوانیت ژمارەکان و خەرجییەکان چاک بکەیتەوە', 'info');
    } else {
      // User clicks "🔒 قفڵکردنەوەی مامەڵە"
      setIsEditingUnlocked(false);
      playSound('success');
      showToast('مامەڵەکە بە سەرکەوتوویی قفڵ کرایەوە و گۆڕانکارییەکان پارێزران', 'success');
      // Persist any active modifications to cloud
      syncPopcornStoreToCloud(store).catch((err) => console.error(err));
    }
  };

  // ----------------------------------------------------
  // ACTIVE TRANSACTION CALCULATIONS & KPIS
  // ----------------------------------------------------
  const { config, trucks, expenses } = safeTransaction;

  // 1. Buying & Selling details
  const totalCargoTons = Number(config.totalTons) || 0;
  const buyPricePerTon = Number(config.buyPricePerTonUSD) || 0;
  const sellPricePerTon = Number(config.sellingPricePerTonUSD) || 0;
  const exchangeRate = Number(config.exchangeRateIQD) || 1530;

  const totalBuyingCost = totalCargoTons * buyPricePerTon; // e.g. 200 * $220 = $44,000
  const expectedTotalRevenue = totalCargoTons * sellPricePerTon; // e.g. 200 * $302 = $60,400
  const grossTradeProfit = expectedTotalRevenue - totalBuyingCost; // e.g. $16,400

  // 2. Transport & Truck Metrics
  const isTransactionCompleted = safeTransaction.status === 'completed';
  const isLocked = isTransactionCompleted && !isEditingUnlocked;

  const totalTonsCarried = useMemo(() => {
    const raw = sumExactDecimals(trucks.map((t) => t.tonsRaw ?? t.tonsCarried));
    if (raw === 0 && isTransactionCompleted) return totalCargoTons;
    return raw;
  }, [trucks, isTransactionCompleted, totalCargoTons]);

  const deliveredTons = useMemo(() => {
    const raw = sumExactDecimals(
      trucks.filter((t) => t.status === 'delivered').map((t) => t.tonsRaw ?? t.tonsCarried)
    );
    if (raw === 0 && isTransactionCompleted) return totalCargoTons;
    return raw;
  }, [trucks, isTransactionCompleted, totalCargoTons]);

  const remainingTonsToTransport = Math.max(0, subtractExactDecimals(totalCargoTons, totalTonsCarried));

  // 3. Cost Iran Side & Cost Iraq Side
  const iranExpenses = useMemo(() => {
    return expenses.filter((e) => e.region === 'iran');
  }, [expenses]);

  const iraqExpenses = useMemo(() => {
    return expenses.filter((e) => e.region === 'iraq');
  }, [expenses]);

  const totalIranSpending = useMemo(() => {
    return iranExpenses.reduce((acc, e) => acc + (Number(e.amountUSD) || 0), 0);
  }, [iranExpenses]);

  const totalIraqSpending = useMemo(() => {
    return iraqExpenses.reduce((acc, e) => acc + (Number(e.amountUSD) || 0), 0);
  }, [iraqExpenses]);

  const totalOperatingExpenses = totalIranSpending + totalIraqSpending;
  const totalOverallProjectCost = totalBuyingCost + totalOperatingExpenses;

  // 4. Net Profit & Partner Split (if any)
  const finalNetProfit = expectedTotalRevenue - totalOverallProjectCost;
  const hasPartner = config.hasPartner !== false;
  const partnerPercent = hasPartner ? Number(config.partnerSharePercent) || 50 : 0;
  const myPercent = 100 - partnerPercent;

  const partnerProfitShare = hasPartner ? (finalNetProfit * partnerPercent) / 100 : 0;
  const myProfitShare = hasPartner ? (finalNetProfit * myPercent) / 100 : finalNetProfit;

  // Track who paid what
  const expensesPaidByPartner = useMemo(() => {
    return expenses
      .filter((e) => e.paidBy === 'partner')
      .reduce((acc, e) => acc + (Number(e.amountUSD) || 0), 0);
  }, [expenses]);

  const expensesPaidByMe = useMemo(() => {
    return expenses
      .filter((e) => e.paidBy === 'me')
      .reduce((acc, e) => acc + (Number(e.amountUSD) || 0), 0);
  }, [expenses]);

  const netDueToPartner = partnerProfitShare + expensesPaidByPartner;

  // Combine Firestore-remembered senders + any senders already present on existing trucks
  const allTruckSenders = useMemo(() => {
    const fromTrucks: string[] = [];
    for (const trans of store.transactions || []) {
      for (const t of trans.trucks || []) {
        if (t.sentBy) fromTrucks.push(t.sentBy);
      }
    }
    return dedupeSenders([...savedTruckSenders, ...fromTrucks]);
  }, [savedTruckSenders, store.transactions]);

  const filteredTruckSenders = useMemo(() => {
    const query = normalizeSenderName(truckForm.sentBy).toLowerCase();
    if (!query) return allTruckSenders;
    return allTruckSenders.filter((name) => name.toLowerCase().includes(query));
  }, [allTruckSenders, truckForm.sentBy]);

  const isNewSenderTyped = useMemo(() => {
    const cleaned = normalizeSenderName(truckForm.sentBy);
    if (!cleaned) return false;
    return !allTruckSenders.some((name) => name.toLowerCase() === cleaned.toLowerCase());
  }, [allTruckSenders, truckForm.sentBy]);

  // Group all trucks in the current deal by sender ("نێردراوە لەلایەن") for live tonnage summary
  const senderTonnageSummary = useMemo(() => {
    const groups = new Map<
      string,
      { name: string; tonsList: Array<number | string>; truckCount: number; isUnspecified: boolean }
    >();

    const allTonsList: Array<number | string> = [];

    for (const t of trucks) {
      const val = t.tonsRaw && t.tonsRaw.trim() ? t.tonsRaw.trim() : Number(t.tonsCarried) || 0;
      allTonsList.push(val);

      const cleaned = normalizeSenderName(t.sentBy || '');
      const isUnspecified = !cleaned;
      const displayName = isUnspecified ? 'دیاری نەکراوە' : cleaned;
      const key = isUnspecified ? '__unspecified__' : cleaned.toLowerCase();

      const existing = groups.get(key);
      if (existing) {
        existing.tonsList.push(val);
        existing.truckCount += 1;
      } else {
        groups.set(key, {
          name: displayName,
          tonsList: [val],
          truckCount: 1,
          isUnspecified,
        });
      }
    }

    const items = Array.from(groups.values())
      .map((entry) => ({
        name: entry.name,
        truckCount: entry.truckCount,
        isUnspecified: entry.isUnspecified,
        totalTons: sumExactDecimals(entry.tonsList),
      }))
      .sort((a, b) => {
        if (a.isUnspecified !== b.isUnspecified) return a.isUnspecified ? 1 : -1;
        return b.totalTons - a.totalTons;
      });

    return {
      items,
      grandTotalTons: sumExactDecimals(allTonsList),
      grandTotalTrucks: trucks.length,
    };
  }, [trucks]);

  // ----------------------------------------------------
  // FILTERED TRUCKS & EXPENSES
  // ----------------------------------------------------
  const filteredTrucks = useMemo(() => {
    return trucks.filter((t) => {
      return (
        truckSearch === '' ||
        t.plateNumber.toLowerCase().includes(truckSearch.toLowerCase()) ||
        t.driverName.toLowerCase().includes(truckSearch.toLowerCase()) ||
        (t.sentBy || '').toLowerCase().includes(truckSearch.toLowerCase()) ||
        (t.destination || '').toLowerCase().includes(truckSearch.toLowerCase())
      );
    });
  }, [trucks, truckSearch]);

  // Combine Firestore-remembered expense recipients + any sentTo already present on expenses
  const allExpenseRecipients = useMemo(() => {
    const fromExpenses: string[] = [];
    for (const trans of store.transactions || []) {
      for (const ex of trans.expenses || []) {
        if (ex.sentTo) fromExpenses.push(ex.sentTo);
      }
    }
    return dedupeSenders([...savedExpenseRecipients, ...fromExpenses]);
  }, [savedExpenseRecipients, store.transactions]);

  const filteredExpenseRecipients = useMemo(() => {
    const query = normalizeSenderName(expenseForm.sentTo).toLowerCase();
    if (!query) return allExpenseRecipients;
    return allExpenseRecipients.filter((name) => name.toLowerCase().includes(query));
  }, [allExpenseRecipients, expenseForm.sentTo]);

  const isNewRecipientTyped = useMemo(() => {
    const cleaned = normalizeSenderName(expenseForm.sentTo);
    if (!cleaned) return false;
    return !allExpenseRecipients.some((name) => name.toLowerCase() === cleaned.toLowerCase());
  }, [allExpenseRecipients, expenseForm.sentTo]);

  // Group all expenses in the current deal by recipient ("نێردراوە بۆ کێ؟") for live total summary
  const expenseRecipientSummary = useMemo(() => {
    const groups = new Map<
      string,
      {
        name: string;
        totalUSD: number;
        totalIranToman: number;
        totalIraqIQD: number;
        count: number;
        isUnspecified: boolean;
      }
    >();

    let rawGrandTotalUSD = 0;

    for (const ex of expenses) {
      const usd = Number(ex.amountUSD) || 0;
      const local = Number(ex.amountLocal) || 0;
      rawGrandTotalUSD += usd;

      const cleaned = normalizeSenderName(ex.sentTo || '');
      const isUnspecified = !cleaned;
      const displayName = isUnspecified ? 'دیاری نەکراوە' : cleaned;
      const key = isUnspecified ? '__unspecified__' : cleaned.toLowerCase();

      const existing = groups.get(key);
      if (existing) {
        existing.totalUSD += usd;
        if (ex.region === 'iran') existing.totalIranToman += local;
        if (ex.region === 'iraq') existing.totalIraqIQD += local;
        existing.count += 1;
      } else {
        groups.set(key, {
          name: displayName,
          totalUSD: usd,
          totalIranToman: ex.region === 'iran' ? local : 0,
          totalIraqIQD: ex.region === 'iraq' ? local : 0,
          count: 1,
          isUnspecified,
        });
      }
    }

    const items = Array.from(groups.values())
      .map((entry) => ({
        ...entry,
        totalUSD: parseFloat(entry.totalUSD.toFixed(2)),
        totalIranToman: Math.round(entry.totalIranToman),
        totalIraqIQD: Math.round(entry.totalIraqIQD),
      }))
      .sort((a, b) => {
        if (a.isUnspecified !== b.isUnspecified) return a.isUnspecified ? 1 : -1;
        return b.totalUSD - a.totalUSD;
      });

    return {
      items,
      grandTotalUSD: parseFloat(rawGrandTotalUSD.toFixed(2)),
      grandTotalCount: expenses.length,
    };
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    let list = activeExpenseTab === 'all' ? expenses : expenses.filter((e) => e.region === activeExpenseTab);
    if (selectedRecipientFilter) {
      list = list.filter(
        (e) => normalizeSenderName(e.sentTo || '').toLowerCase() === selectedRecipientFilter.toLowerCase()
      );
    }
    return list;
  }, [expenses, activeExpenseTab, selectedRecipientFilter]);

  // ----------------------------------------------------
  // TRANSACTION HANDLERS
  // ----------------------------------------------------
  const handleOpenCreateTransaction = () => {
    setNewTransactionForm({
      name: '',
      totalTons: '',
      buyPricePerTonUSD: '',
      sellingPricePerTonUSD: '',
      originCountry: '',
      destinationCity: '',
      hasPartner: false,
      partnerName: '',
      partnerSharePercent: '50',
      exchangeRateIQD: '',
      notes: '',
    });
    setIsNewTransactionModalOpen(true);
  };

  const handleCreateTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newTransactionForm.name.trim();
    if (!cleanName) {
      playSound('error');
      return;
    }

    const newId = `trans-${Date.now()}`;
    unmarkDeletedTransactionId(newId);
    const newConfig: PopcornShipmentConfig = {
      id: `config-${Date.now()}`,
      title: cleanName,
      originCountry: newTransactionForm.originCountry.trim() || '',
      destinationCity: newTransactionForm.destinationCity.trim() || '',
      totalTons: Number(newTransactionForm.totalTons) || 0,
      buyPricePerTonUSD: Number(newTransactionForm.buyPricePerTonUSD) || 0,
      sellingPricePerTonUSD: Number(newTransactionForm.sellingPricePerTonUSD) || 0,
      hasPartner: Boolean(newTransactionForm.hasPartner),
      partnerName: newTransactionForm.partnerName.trim() || '',
      partnerSharePercent: Number(newTransactionForm.partnerSharePercent) || 50,
      exchangeRateIQD: Number(newTransactionForm.exchangeRateIQD) || 1530,
      notes: newTransactionForm.notes.trim() || '',
      updatedAt: new Date().toISOString(),
    };

    const newTrans: PopcornTransaction = {
      id: newId,
      name: cleanName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      status: 'active',
      config: newConfig,
      trucks: [],
      expenses: [],
    };

    try {
      setIsCreatingTransaction(true);
      // DIRECT WRITE TO FIRESTORE "transactions" COLLECTION
      await saveTransactionToCloud(newTrans);

      setSelectedTransactionId(newId);
      setIsNewTransactionModalOpen(false);
      confetti({
        particleCount: 70,
        spread: 70,
        origin: { y: 0.6 },
      });
      playSound('success');
      showToast(`مامەڵەی «${cleanName}» بە سەرکەوتوویی لە داتابەیس تۆمارکرا.`, 'success');
    } catch (err: any) {
      console.error('Failed to create transaction in Firestore:', err);
      playSound('error');
      showToast(`هەڵە لە تۆمارکردن لە داتابەیس: ${err?.message || 'پەیوەندی نەبەسترا'}. تکایە ئینتەرنێت بپشکنە.`, 'error');
    } finally {
      setIsCreatingTransaction(false);
    }
  };

  const handleSaveEditTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە - تکایە سەرەتا بیکەوە بۆ دەستکاریکردن', 'warning');
      return;
    }
    if (!editTransactionName.trim()) {
      playSound('error');
      return;
    }

    updateActiveTransaction((current) => ({
      ...current,
      name: editTransactionName.trim(),
      config: {
        ...editTransactionForm,
        title: editTransactionName.trim(),
        totalTons: Number(editTransactionForm.totalTons) || 0,
        buyPricePerTonUSD: Number(editTransactionForm.buyPricePerTonUSD) || 0,
        sellingPricePerTonUSD: Number(editTransactionForm.sellingPricePerTonUSD) || 0,
        partnerSharePercent: Number(editTransactionForm.partnerSharePercent) || 50,
        exchangeRateIQD: Number(editTransactionForm.exchangeRateIQD) || 1530,
        updatedAt: new Date().toISOString(),
      },
    }));

    setIsEditTransactionModalOpen(false);
    playSound('success');
    showToast('گۆڕانکارییەکانی مامەڵە لە داتابەیس نوێکرانەوە.', 'success');
  };

  const handleDeleteTransaction = async (id: string) => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە و ناتوانیت بیسڕیتەوە', 'warning');
      return;
    }
    if (store.transactions.length <= 1) {
      alert('ناتوانیت تەنها مامەڵەی ماوە بسڕیتەوە!');
      return;
    }

    try {
      setIsDeletingTransaction(true);
      // DIRECT DELETION FROM FIRESTORE "transactions" COLLECTION
      await deleteTransactionFromCloud(id);
      if (selectedTransactionId === id) {
        setSelectedTransactionId(null);
      }
      playSound('delete');
      showToast('مامەڵەکە بە سەرکەوتوویی لە داتابەیس سڕایەوە.', 'success');
    } catch (err: any) {
      console.error('Failed to delete transaction from Firestore:', err);
      playSound('error');
      showToast(`هەڵە لە سڕینەوە لە داتابەیس: ${err?.message || 'پەیوەندی نەبەسترا'}`, 'error');
    } finally {
      setIsDeletingTransaction(false);
      setTransactionToDelete(null);
    }
  };

  // ----------------------------------------------------
  // TRUCK HANDLERS
  // ----------------------------------------------------
  const handleOpenAddTruck = () => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە - تکایە سەرەتا کلیک لە کردنەوەی مامەڵە بۆ دەستکاریکردن بکە', 'warning');
      return;
    }
    setEditingTruck(null);
    setTruckForm({
      plateNumber: '',
      tonsCarried: '',
      driverName: '',
      sentBy: '',
      destination: '',
      dispatchDate: new Date().toISOString().split('T')[0],
      notes: '',
    });
    setIsSenderDropdownOpen(false);
    setSenderHighlightIndex(-1);
    setIsTruckModalOpen(true);
  };

  const handleOpenEditTruck = (truck: PopcornTruck) => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە - تکایە سەرەتا کلیک لە کردنەوەی مامەڵە بۆ دەستکاریکردن بکە', 'warning');
      return;
    }
    setEditingTruck(truck);
    setTruckForm({
      plateNumber: truck.plateNumber,
      tonsCarried:
        truck.tonsRaw && truck.tonsRaw.trim() !== '' ? truck.tonsRaw.trim() : String(truck.tonsCarried),
      driverName: truck.driverName,
      sentBy: truck.sentBy || '',
      destination: truck.destination || '',
      dispatchDate: truck.dispatchDate,
      notes: truck.notes || '',
    });
    setIsSenderDropdownOpen(false);
    setSenderHighlightIndex(-1);
    setIsTruckModalOpen(true);
  };

  const handleSaveTruck = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە و گۆڕانکاری وەرناگیرێت', 'warning');
      return;
    }
    const rawTons = truckForm.tonsCarried.trim();
    const numericTons = Number(rawTons);
    if (!truckForm.plateNumber.trim() || !rawTons || isNaN(numericTons) || numericTons <= 0 || !truckForm.driverName.trim()) {
      playSound('error');
      return;
    }

    const dest = truckForm.destination.trim() || '';
    const truckNotes = truckForm.notes.trim() || '';
    const senderName = normalizeSenderName(truckForm.sentBy);

    // Auto-remember sender name locally & in Firestore for instant multi-device sync
    if (senderName) {
      setSavedTruckSenders((prev) => dedupeSenders([...prev, senderName]));
      saveTruckSenderToCloud(senderName).catch(() => {});
    }

    updateActiveTransaction((current) => {
      let updatedTrucks: PopcornTruck[];
      if (editingTruck) {
        updatedTrucks = current.trucks.map((t) =>
          t.id === editingTruck.id
            ? {
                ...t,
                plateNumber: truckForm.plateNumber.trim(),
                tonsCarried: numericTons,
                tonsRaw: rawTons,
                driverName: truckForm.driverName.trim(),
                sentBy: senderName,
                destination: dest,
                dispatchDate: truckForm.dispatchDate,
                notes: truckNotes,
              }
            : t
        );
      } else {
        const newTruck: PopcornTruck = {
          id: `truck-${Date.now()}`,
          plateNumber: truckForm.plateNumber.trim(),
          tonsCarried: numericTons,
          tonsRaw: rawTons,
          driverName: truckForm.driverName.trim(),
          sentBy: senderName,
          destination: dest,
          dispatchDate: truckForm.dispatchDate,
          notes: truckNotes,
        };
        updatedTrucks = [newTruck, ...current.trucks];
      }
      return {
        ...current,
        trucks: updatedTrucks,
      };
    });

    setIsSenderDropdownOpen(false);
    setSenderHighlightIndex(-1);
    setIsTruckModalOpen(false);
    playSound('success');
  };

  const handleDeleteTruck = (id: string) => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە و ناتوانیت بیسڕیتەوە', 'warning');
      return;
    }
    updateActiveTransaction((current) => ({
      ...current,
      trucks: current.trucks.filter((t) => t.id !== id),
    }));
    setTruckToDelete(null);
    playSound('delete');
  };

  // ----------------------------------------------------
  // EXPENSE HANDLERS
  // ----------------------------------------------------
  const handleTomanCalculation = (tomanVal: string, rateVal: string) => {
    const toman = Number(tomanVal) || 0;
    const rate = Number(rateVal) || 0;
    if (toman > 0 && rate > 0) {
      const calculatedUSD = toman / rate;
      const formatted = Math.round(calculatedUSD * 100) / 100;
      setExpenseForm((prev) => ({
        ...prev,
        amountLocal: tomanVal,
        exchangeRate: rateVal,
        amountUSD: formatted.toString(),
      }));
    } else {
      setExpenseForm((prev) => ({
        ...prev,
        amountLocal: tomanVal,
        exchangeRate: rateVal,
      }));
    }
  };

  const handleOpenAddExpense = (defaultRegion?: 'iran' | 'iraq') => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە - تکایە سەرەتا کلیک لە کردنەوەی مامەڵە بۆ دەستکاریکردن بکە', 'warning');
      return;
    }
    setEditingExpense(null);
    setExpenseForm({
      region: defaultRegion || (activeExpenseTab === 'iraq' ? 'iraq' : 'iran'),
      title: '',
      category: '',
      amountUSD: '',
      amountLocal: '',
      exchangeRate: '',
      date: new Date().toISOString().split('T')[0],
      paidBy: 'me',
      sentTo: '',
      notes: '',
    });
    setIsRecipientDropdownOpen(false);
    setRecipientHighlightIndex(-1);
    setIsExpenseModalOpen(true);
  };

  const handleOpenEditExpense = (expense: PopcornExpense) => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە - تکایە سەرەتا کلیک لە کردنەوەی مامەڵە بۆ دەستکاریکردن بکە', 'warning');
      return;
    }
    setEditingExpense(expense);
    setExpenseForm({
      region: expense.region,
      title: expense.title || '',
      category: expense.category || '',
      amountUSD: String(expense.amountUSD),
      amountLocal: expense.amountLocal ? String(expense.amountLocal) : '',
      exchangeRate: expense.exchangeRate ? String(expense.exchangeRate) : '',
      date: expense.date,
      paidBy: expense.paidBy,
      sentTo: expense.sentTo || '',
      notes: expense.notes || '',
    });
    setIsRecipientDropdownOpen(false);
    setRecipientHighlightIndex(-1);
    setIsExpenseModalOpen(true);
  };

  const handleSaveExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە و گۆڕانکاری وەرناگیرێت', 'warning');
      return;
    }
    if (!expenseForm.amountUSD) {
      playSound('error');
      return;
    }

    const usd = Number(expenseForm.amountUSD) || 0;
    const local = expenseForm.amountLocal ? Number(expenseForm.amountLocal) : 0;
    const exRate = expenseForm.exchangeRate ? Number(expenseForm.exchangeRate) : 0;
    const expNotes = expenseForm.notes.trim() || '';
    const recipientName = normalizeSenderName(expenseForm.sentTo);

    // Auto-remember recipient name locally & in Firestore for instant multi-device sync
    if (recipientName) {
      setSavedExpenseRecipients((prev) => dedupeSenders([...prev, recipientName]));
      saveExpenseRecipientToCloud(recipientName).catch(() => {});
    }

    updateActiveTransaction((current) => {
      let updatedExpenses: PopcornExpense[];
      if (editingExpense) {
        updatedExpenses = current.expenses.map((ex) =>
          ex.id === editingExpense.id
            ? {
                ...ex,
                region: expenseForm.region,
                title: expenseForm.title?.trim() || (expenseForm.region === 'iran' ? 'خەرجی ئێران' : 'خەرجی عێراق'),
                category: expenseForm.category?.trim() || '',
                amountUSD: usd,
                amountLocal: local,
                exchangeRate: exRate,
                date: expenseForm.date,
                paidBy: expenseForm.paidBy,
                sentTo: recipientName,
                notes: expNotes,
              }
            : ex
        );
      } else {
        const newExpense: PopcornExpense = {
          id: `exp-${Date.now()}`,
          region: expenseForm.region,
          title: expenseForm.title?.trim() || (expenseForm.region === 'iran' ? 'خەرجی ئێران' : 'خەرجی عێراق'),
          category: expenseForm.category?.trim() || '',
          amountUSD: usd,
          amountLocal: local,
          exchangeRate: exRate,
          date: expenseForm.date,
          paidBy: expenseForm.paidBy,
          sentTo: recipientName,
          notes: expNotes,
        };
        updatedExpenses = [newExpense, ...current.expenses];
      }
      return {
        ...current,
        expenses: updatedExpenses,
      };
    });

    setIsRecipientDropdownOpen(false);
    setRecipientHighlightIndex(-1);
    setIsExpenseModalOpen(false);
    playSound('success');
  };

  const handleDeleteExpense = (id: string) => {
    if (isLocked) {
      showToast('مامەڵەکە قفڵ کراوە و ناتوانیت بیسڕیتەوە', 'warning');
      return;
    }
    updateActiveTransaction((current) => ({
      ...current,
      expenses: current.expenses.filter((e) => e.id !== id),
    }));
    setExpenseToDelete(null);
    playSound('delete');
  };

  // Copy Summary to Clipboard
  const handleCopySummary = () => {
    if (!activeTransaction) return;
    const text = `📊 مامەڵەی: ${activeTransaction.name}
----------------------------------------
${config.originCountry ? `📍 سەرچاوە: ${config.originCountry}\n` : ''}⚖️ بڕی بار: ${formatNumber(totalCargoTons)} تۆن
💵 نرخی کڕین: $${buyPricePerTon}/تۆن | کۆی کڕین: ${formatUSD(totalBuyingCost)}
${sellPricePerTon > 0 ? `📈 نرخی فرۆشتن: $${sellPricePerTon}/تۆن | کۆی داهات: ${formatUSD(expectedTotalRevenue)}` : '📈 نرخی فرۆشتن: دیاری نەکراوە (None)'}
----------------------------------------
🚚 بارهەڵگرەکانی ئێران:
- بڕی باری هاتووی تۆمارکراو: ${formatExactTonnage(totalTonsCarried)} تۆن (${trucks.length} بارهەڵگر)
- بڕی ماوە: ${formatExactTonnage(remainingTonsToTransport)} تۆن
----------------------------------------
📉 خەرجییەکان:
- خەرجییەکانی ئێران و ترانزێت: ${formatUSD(totalIranSpending)}
- خەرجییەکانی ناوخۆی عێراق و گومرگ: ${formatUSD(totalIraqSpending)}
- کۆی گشتی تێچووی هەموو مامەڵەکە: ${formatUSD(totalOverallProjectCost)}
----------------------------------------
${sellPricePerTon > 0 ? `💎 قازانجی پوختەی گشتی (Net): ${formatUSD(finalNetProfit)}` : '💎 قازانجی پوختەی گشتی: چاوەڕوانی فرۆشتن (Pending)'}
${
  hasPartner
    ? `🤝 حیساباتی شەراکەت (${config.partnerName}):
- پشکی من (%${myPercent}): ${sellPricePerTon > 0 ? formatUSD(myProfitShare) : '—'}
- پشکی هاوبەش (%${partnerPercent}): ${sellPricePerTon > 0 ? formatUSD(partnerProfitShare) : '—'}`
    : `👤 مامەڵەی تەواو تایبەت (بێ هاوبەش - ١٠٠٪ قازانج بۆ خۆت)`
}
----------------------------------------
تۆمارکراوە لە سیستەمی Dana Mahjad`;

    navigator.clipboard.writeText(text);
    setCopiedSummary(true);
    playSound('success');
    setTimeout(() => setCopiedSummary(false), 2500);
  };

  return (
    <div className="space-y-6 pb-16">
      {!activeTransaction ? (
        /* ====================================================
           TRANSACTION SELECTION VIEW (کام مامەڵە دەتەوێت ببینیت؟)
           ==================================================== */
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="rounded-2xl bg-[#0f1115] border border-white/[0.08] p-5 sm:p-7 shadow-lg">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-5">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-white/5 border border-white/10 text-neutral-300 mb-3">
                  <Layers className="w-3.5 h-3.5 text-neutral-400" />
                  <span>مامەڵکردنی کاڵا</span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                  کام مامەڵە دەتەوێت ببینیت؟
                </h1>
                <p className="text-xs sm:text-sm text-neutral-400 mt-1.5 max-w-xl leading-relaxed">
                  تکایە ئەو مامەڵەیە هەڵبژێرە کە دەتەوێت چاودێری و وردەکاریی حیسابات و بارهەڵگرەکانی بکەیت.
                </p>
              </div>

              {/* Actions */}
              <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                {/* Export All Transactions to Excel */}
                <button
                  type="button"
                  onClick={() => {
                    exportPopcornToExcel(store.transactions);
                    playSound('success');
                  }}
                  className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 hover:border-white/20 text-xs sm:text-sm font-semibold text-neutral-200 hover:text-white transition-all cursor-pointer select-none"
                  title="داگرتنی ئێکسڵی سەرجەم مامەڵەکان (فایلی دەوڵەمەند)"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                  <span>داگرتنی ئێکسڵ ({store.transactions.length} مامەڵە)</span>
                </button>

                <button
                  onClick={handleOpenCreateTransaction}
                  className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white text-black hover:bg-neutral-200 text-xs sm:text-sm font-bold shadow-sm transition-colors cursor-pointer select-none"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>مامەڵەی نوێ</span>
                </button>
              </div>
            </div>

            {/* Search Input (if multiple transactions) */}
            {store.transactions.length > 1 && (
              <div className="mt-5 pt-5 border-t border-white/[0.06]">
                <div className="relative max-w-md">
                  <Search className="w-4 h-4 absolute right-3.5 top-1/2 -translate-y-1/2 text-neutral-500 pointer-events-none" />
                  <input
                    type="text"
                    value={transactionSearchQuery}
                    onChange={(e) => setTransactionSearchQuery(e.target.value)}
                    placeholder="گەڕان بەپێی ناوی مامەڵە، وڵات یان هاوبەش..."
                    className="w-full bg-[#050505] border border-white/10 focus:border-white/30 rounded-xl pr-10 pl-9 py-2.5 text-xs sm:text-sm text-white placeholder-neutral-500 focus:outline-none transition-colors"
                  />
                  {transactionSearchQuery && (
                    <button
                      onClick={() => setTransactionSearchQuery('')}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-white cursor-pointer"
                      title="سڕینەوە"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Transactions Grid */}
          {filteredTransactions.length === 0 ? (
            <div className="rounded-2xl bg-[#0f1115] border border-white/[0.08] p-12 text-center">
              <div className="w-12 h-12 rounded-2xl bg-white/[0.04] border border-white/10 flex items-center justify-center mx-auto mb-4 text-neutral-400">
                <Truck className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-white mb-1">هیچ مامەڵەیەک نەدۆزرایەوە</h3>
              <p className="text-xs text-neutral-400 max-w-sm mx-auto mb-5">
                {transactionSearchQuery
                  ? 'هیچ مامەڵەیەک بەم ناوە یان وڵاتە نەدۆزرایەوە، دەتوانیت وشەی گەڕان پاکبکەیتەوە.'
                  : 'تۆ تا ئێستا هیچ مامەڵەیەکت تۆمار نەکردووە، یەکەمین مامەڵەت دروست بکە.'}
              </p>
              {transactionSearchQuery ? (
                <button
                  onClick={() => setTransactionSearchQuery('')}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <span>سڕینەوەی گەڕان</span>
                </button>
              ) : (
                <button
                  onClick={handleOpenCreateTransaction}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 text-xs font-bold transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>مامەڵەی نوێ</span>
                </button>
              )}
            </div>
          ) : (
            <div className="deals-grid grid grid-cols-2 md:grid-cols-2 lg:grid-cols-3 gap-2 md:gap-4 lg:gap-5">
              {filteredTransactions.map((trans) => {
                const totalTons = Number(trans.config.totalTons) || 0;
                const buyPrice = Number(trans.config.buyPricePerTonUSD) || 0;
                const sellPrice = Number(trans.config.sellingPricePerTonUSD) || 0;
                const truckCount = trans.trucks?.length || 0;
                const isCompleted = trans.status === 'completed';
                const truckTons = sumExactDecimals(
                  (trans.trucks || [])
                    .filter((t) => !t.status || t.status === 'delivered')
                    .map((t) => t.tonsRaw ?? t.tonsCarried)
                );
                const arrivedTons = truckTons > 0 ? truckTons : isCompleted ? totalTons : 0;
                const arrivedPercent = totalTons > 0 ? Math.min(100, Math.round((arrivedTons / totalTons) * 100)) : 0;
                const expenseCount = trans.expenses?.length || 0;
                const partnerShortText = trans.config.hasPartner
                  ? trans.config.partnerName
                    ? `${trans.config.partnerName} (${trans.config.partnerSharePercent}%)`
                    : `هاوبەش (${trans.config.partnerSharePercent}%)`
                  : 'بێ هاوبەش (تایبەت)';

                return (
                  <div
                    key={trans.id}
                    onClick={() => {
                      setSelectedTransactionId(trans.id);
                      playSound('click');
                    }}
                    className={`deal-card rounded-2xl p-5 shadow-lg group cursor-pointer flex flex-col justify-between transition-all duration-200 relative overflow-hidden ${
                      isCompleted
                        ? 'deal-card-completed bg-gradient-to-b from-[#0b1b14] via-[#091711] to-[#07130e] border border-emerald-500/35 hover:border-emerald-500/55 shadow-emerald-950/30'
                        : 'bg-[#0f1115] border border-white/[0.08] hover:border-white/25 hover:bg-[#13161e]'
                    }`}
                  >
                    <div className="min-w-0">
                      {/* Card Header: Icon, Name & Status */}
                      <div className="deal-card-header flex items-start justify-between gap-3 mb-3.5">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div
                            className={`deal-card-icon p-2.5 rounded-xl border transition-colors shrink-0 ${
                              isCompleted
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25 group-hover:bg-emerald-500 group-hover:text-black'
                                : 'bg-white/[0.04] text-white border-white/[0.08] group-hover:bg-white group-hover:text-black'
                            }`}
                          >
                            <Truck className="w-5 h-5" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <h2 className="deal-card-title text-base sm:text-lg font-bold text-white group-hover:text-white transition-colors truncate">
                              {trans.name}
                            </h2>
                          </div>
                        </div>

                        {isCompleted ? (
                          <span className="deal-card-status px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1 shrink-0 shadow-sm shadow-emerald-950/40">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 deal-card-status-icon" />
                            <span>تەواوکراو</span>
                          </span>
                        ) : (
                          <span className="deal-card-status px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0">
                            چالاک
                          </span>
                        )}
                      </div>

                      {/* 4 Metrics Grid (Desktop 2x2 / Mobile 4 compact key-value rows) */}
                      <div className={`deal-card-metrics grid grid-cols-2 gap-2 my-4 pt-3 border-t text-xs ${
                        isCompleted ? 'border-emerald-500/15' : 'border-white/[0.06]'
                      }`}>
                        <div className={`deal-metric-item p-2.5 rounded-xl border ${
                          isCompleted ? 'bg-[#050e09]/80 border-emerald-500/15' : 'bg-[#050505] border-white/[0.06]'
                        }`}>
                          <span className="deal-metric-label text-[10px] text-neutral-400 block mb-0.5">کۆی بار</span>
                          <span className="deal-metric-value font-bold text-white font-numeric">
                            {formatNumber(totalTons)} <span className="deal-metric-unit text-[10px] font-normal text-neutral-400">تۆن</span>
                          </span>
                        </div>

                        <div className={`deal-metric-item p-2.5 rounded-xl border ${
                          isCompleted ? 'bg-[#050e09]/80 border-emerald-500/15' : 'bg-[#050505] border-white/[0.06]'
                        }`}>
                          <div className="deal-metric-head flex items-center justify-between mb-0.5">
                            <span className="deal-metric-label text-[10px] text-neutral-400">باری گەیشتوو</span>
                            {totalTons > 0 && (
                              <span className={`deal-metric-percent text-[9px] font-bold px-1.5 py-0.5 rounded font-numeric ${
                                isCompleted || arrivedTons >= totalTons
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-white/10 text-neutral-300 border border-white/10'
                              }`}>
                                {arrivedPercent}%
                              </span>
                            )}
                          </div>
                          <span className={`deal-metric-value font-bold font-numeric ${
                            isCompleted || arrivedTons > 0 ? 'text-emerald-400' : 'text-white'
                          }`}>
                            {formatExactTonnage(arrivedTons)} <span className="deal-metric-unit text-[10px] font-normal text-neutral-400">تۆن</span>
                          </span>
                        </div>

                        <div className={`deal-metric-item p-2.5 rounded-xl border ${
                          isCompleted ? 'bg-[#050e09]/80 border-emerald-500/15' : 'bg-[#050505] border-white/[0.06]'
                        }`}>
                          <span className="deal-metric-label text-[10px] text-neutral-400 block mb-0.5">نرخی کڕین</span>
                          <span className="deal-metric-value font-bold text-white font-numeric">
                            ${formatNumber(buyPrice)} <span className="deal-metric-unit text-[10px] font-normal text-neutral-400">/ تۆن</span>
                          </span>
                        </div>

                        <div className={`deal-metric-item p-2.5 rounded-xl border ${
                          isCompleted ? 'bg-[#050e09]/80 border-emerald-500/15' : 'bg-[#050505] border-white/[0.06]'
                        }`}>
                          <span className="deal-metric-label text-[10px] text-neutral-400 block mb-0.5">نرخی فرۆشتن</span>
                          <span className="deal-metric-value font-bold text-white font-numeric">
                            {sellPrice > 0 ? (
                              <>
                                ${formatNumber(sellPrice)}{' '}
                                <span className="deal-metric-unit text-[10px] font-normal text-neutral-400">/ تۆن</span>
                              </>
                            ) : (
                              <span className="deal-metric-none text-neutral-400 text-xs font-medium">
                                دیاری نەکراوە<span className="deal-metric-none-en"> (None)</span>
                              </span>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Partner info and expenses badge */}
                      <div className="deal-card-meta-desktop hidden md:flex text-[11px] text-neutral-400 items-center justify-between pb-3">
                        <span className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-neutral-500" />
                          <span>{partnerShortText}</span>
                        </span>
                        <span>
                          {truckCount > 0 ? `${truckCount} بارهەڵگر • ` : ''}
                          {expenseCount} خەرجی تۆمارکراو
                        </span>
                      </div>

                      {/* Compact single-line Partner & Expenses on Mobile */}
                      <div className="deal-card-meta-mobile md:hidden text-neutral-400 truncate">
                        {partnerShortText} • {expenseCount} خەرجی
                      </div>
                    </div>

                    {/* Card Footer: Open CTA */}
                    <div className={`deal-card-footer pt-3 border-t flex items-center justify-between mt-auto ${
                      isCompleted ? 'border-emerald-500/15' : 'border-white/[0.06]'
                    }`}>
                      <div className={`deal-card-cta flex items-center gap-2 text-xs font-bold transition-colors ${
                        isCompleted ? 'text-emerald-300 group-hover:text-emerald-200' : 'text-white group-hover:text-neutral-200'
                      }`}>
                        <span className="deal-cta-full">بینینی ئەم مامەڵەیە</span>
                        <span className="deal-cta-short">بینین</span>
                        <ArrowRight className="deal-cta-arrow w-3.5 h-3.5 group-hover:-translate-x-1 transition-transform" />
                      </div>

                      <div className="deal-card-actions flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            exportPopcornToExcel(trans, { singleOnly: true });
                            playSound('success');
                          }}
                          className="deal-card-action-btn p-2 rounded-lg text-neutral-400 hover:text-emerald-400 hover:bg-emerald-500/10 transition-colors cursor-pointer"
                          title={`داگرتنی فایلی ئێکسڵی مامەڵەی «${trans.name}»`}
                        >
                          <FileSpreadsheet className="w-4 h-4" />
                        </button>

                        {store.transactions.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              setTransactionToDelete(trans);
                            }}
                            className="deal-card-action-btn p-2 rounded-lg text-neutral-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
                            title="سڕینەوەی ئەم مامەڵەیە"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ====================================================
           ACTIVE TRANSACTION DASHBOARD VIEW
           ==================================================== */
        <>
          {/* ====================================================
              TOP HERO & TRANSACTION SWITCHER BAR (MINIMALIST DARK)
              ==================================================== */}
          <div className={`rounded-2xl p-5 md:p-6 shadow-lg transition-colors ${
            activeTransaction.status === 'completed'
              ? 'bg-gradient-to-b from-[#0b1b14] via-[#091711] to-[#07130e] border border-emerald-500/35 shadow-emerald-950/20'
              : 'bg-[#0f1115] border border-white/[0.08]'
          }`}>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-5">
              {/* Left: Transaction Brand & Back Button */}
              <div className="flex items-center gap-3 flex-wrap">
                <button
                  onClick={() => {
                    setSelectedTransactionId(null);
                    playSound('click');
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#050505] hover:bg-white/10 text-neutral-300 hover:text-white border border-white/10 hover:border-white/25 text-xs font-semibold transition-colors cursor-pointer select-none"
                  title="گەڕانەوە بۆ هەڵبژاردنی مامەڵە"
                >
                  <ArrowRight className="w-4 h-4 ml-0.5" />
                  <span>هەڵبژاردنی مامەڵە</span>
                </button>

                <div className="flex items-center gap-2.5 flex-wrap">
                  <h1 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                    {activeTransaction.name}
                  </h1>
                  {activeTransaction.status === 'completed' && (
                    <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 flex items-center gap-1.5 shadow-sm shadow-emerald-950/40">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>تەواوکراو</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Right: Modern Command Toolbar */}
              <div className="flex items-center gap-2.5 flex-wrap w-full lg:w-auto">
                {/* Transaction Dropdown Switcher */}
                <div className="relative flex items-center bg-[#050505] hover:bg-[#12141a] border border-white/10 hover:border-white/20 rounded-xl px-3 py-2 transition-colors max-w-full">
                  <Layers className="w-4 h-4 text-neutral-400 ml-2 shrink-0" />
                  <select
                    value={activeTransaction.id}
                    onChange={(e) => {
                      setSelectedTransactionId(e.target.value);
                      persistStore({
                        ...store,
                        activeTransactionId: e.target.value,
                      });
                      playSound('click');
                    }}
                    className="bg-transparent text-xs font-semibold text-white pr-2 pl-4 focus:outline-none cursor-pointer max-w-[180px] sm:max-w-xs truncate"
                  >
                    {store.transactions.map((trans) => (
                      <option key={trans.id} value={trans.id} className="bg-[#0f1115] text-white">
                        {trans.name} ({trans.config.totalTons} تۆن){trans.status === 'completed' ? ' ✓' : ''}
                      </option>
                    ))}
                  </select>
                </div>

            {/* CREATE NEW TRANSACTION BUTTON */}
            <button
              onClick={handleOpenCreateTransaction}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 text-xs font-bold shadow-sm transition-colors cursor-pointer"
              title="دروستکردنی مامەڵەی نوێ بۆ مامەڵکردنی کاڵا"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" />
              <span>مامەڵەی نوێ</span>
            </button>

            {/* Action Group: Settings, Excel, Copy, Delete */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#050505] border border-white/10">
              {/* Edit Active Transaction Settings */}
              <button
                onClick={() => {
                  if (isLocked) {
                    showToast('مامەڵەکە قفڵ کراوە - پێویستە سەرەتا بیکەیتەوە بۆ دەستکاریکردنی ڕێکخستنەکان', 'warning');
                    return;
                  }
                  setEditTransactionForm(config);
                  setEditTransactionName(activeTransaction.name);
                  setIsEditTransactionModalOpen(true);
                }}
                disabled={isLocked}
                className={`p-2 rounded-lg transition-colors ${
                  isLocked
                    ? 'opacity-35 cursor-not-allowed text-neutral-600'
                    : 'hover:bg-white/[0.06] text-neutral-400 hover:text-white cursor-pointer'
                }`}
                title={isLocked ? 'مامەڵەکە قفڵ کراوە - پێویستە سەرەتا بیکەیتەوە' : 'دەستکاریکردنی ناوی مامەڵە، نرخەکان و شەراکەت'}
              >
                <Settings className="w-4 h-4" />
              </button>

              {/* Export Excel Button */}
              <button
                onClick={() => {
                  if (store.transactions.length > 1) {
                    setIsExportOptionsModalOpen(true);
                  } else {
                    exportPopcornToExcel(safeTransaction);
                  }
                  playSound('success');
                }}
                className="p-2 rounded-lg hover:bg-white/[0.06] text-neutral-400 hover:text-emerald-400 transition-colors cursor-pointer"
                title="داگرتنی فایلی ئێکسڵ (.xlsx)"
              >
                <FileSpreadsheet className="w-4 h-4" />
              </button>

              {/* Copy Summary */}
              <button
                onClick={handleCopySummary}
                className="p-2 rounded-lg hover:bg-white/[0.06] text-neutral-400 hover:text-white transition-colors cursor-pointer"
                title="کۆپیکردنی پوختەی ئەم مامەڵەیە بۆ واتساپ"
              >
                {copiedSummary ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
              </button>

              {/* Delete Transaction (if more than 1) */}
              {store.transactions.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    if (isLocked) {
                      showToast('نەتوانرا: مامەڵەی تەواوکراوی قفڵکراو ناسڕدرێتەوە', 'warning');
                      return;
                    }
                    setTransactionToDelete(activeTransaction);
                  }}
                  disabled={isLocked}
                  className={`p-2 rounded-lg transition-colors ${
                    isLocked
                      ? 'opacity-30 cursor-not-allowed text-neutral-600'
                      : 'hover:bg-rose-500/10 text-neutral-400 hover:text-rose-400 cursor-pointer'
                  }`}
                  title={isLocked ? 'مامەڵەکە قفڵ کراوە' : 'سڕینەوەی ئەم مامەڵەیە'}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================
          COMPLETED TRANSACTION NOTICE BANNER
          ==================================================== */}
      {isTransactionCompleted && (
        <motion.div
          initial={{ opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          className={`rounded-2xl p-4 md:p-4.5 border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-lg transition-colors select-none ${
            isLocked
              ? 'bg-emerald-950/30 border-emerald-500/35 text-emerald-200 shadow-emerald-950/30'
              : 'bg-amber-950/30 border-amber-500/40 text-amber-200 shadow-amber-950/30'
          }`}
        >
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl border shrink-0 ${
              isLocked
                ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                : 'bg-amber-500/20 text-amber-400 border-amber-500/40'
            }`}>
              {isLocked ? <Lock className="w-5 h-5" /> : <Unlock className="w-5 h-5" />}
            </div>
            <div>
              <p className={`text-xs sm:text-sm font-bold ${isLocked ? 'text-emerald-200' : 'text-amber-200'}`}>
                {isLocked
                  ? 'ئەم مامەڵەیە بە تەواوکراو دیاری کراوە و قفڵ کراوە.'
                  : 'دۆخی دەستکاریکردن کارایە: دەتوانیت ژمارەکان و خەرجییەکان چاک بکەیتەوە.'}
              </p>
              <p className={`text-[11px] mt-0.5 ${isLocked ? 'text-emerald-400/80' : 'text-amber-400/80'}`}>
                {isLocked
                  ? 'بۆ پاراستنی حیساباتەکان لە دەستکاری نەخوازراو، فۆڕم و داتاکان قفڵ کراون (Read-Only).'
                  : 'ئاگاداربە! گۆڕانکاری لە نرخ، بارهەڵگر یان خەرجییەکان ڕاستەوخۆ حیساباتەکان نوێ دەکاتەوە.'}
                {activeTransaction.completedAt && (
                  <span className={`mr-2 font-medium ${isLocked ? 'text-emerald-300' : 'text-amber-300'}`}>
                    • بەرواری تەواوبوون: {new Date(activeTransaction.completedAt).toLocaleDateString('ku-IQ', { year: 'numeric', month: 'long', day: 'numeric' })}
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleToggleEditLock}
            disabled={isCloudSyncing}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-all shadow-sm ${
              isLocked
                ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 hover:text-amber-200 border border-amber-500/35'
                : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40'
            }`}
            title={isLocked ? 'کردنەوەی مامەڵە بۆ دەستکاریکردن' : 'قفڵکردنەوەی مامەڵە'}
          >
            {isLocked ? (
              <>
                <Unlock className="w-4 h-4 text-amber-400" />
                <span>🔓 کردنەوەی مامەڵە بۆ دەستکاریکردن</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4 text-emerald-400" />
                <span>🔒 قفڵکردنەوەی مامەڵە</span>
              </>
            )}
          </button>
        </motion.div>
      )}

      {/* Main editable sections container (strict lock applied when transaction is completed and not unlocked) */}
      <div className={`space-y-6 ${isLocked ? 'transaction-locked' : ''}`}>
      {/* ====================================================
          1. FINANCIAL KPIS (5 UNIFIED MINIMALIST CARDS)
          ==================================================== */}
      <div>
        <div className="flex items-center justify-between mb-3 px-1">
          <div className="flex items-center gap-2">
            <Coins className="w-4 h-4 text-neutral-400" />
            <h2 className="text-xs font-semibold text-neutral-400 uppercase tracking-wider">
              پوختەی دارایی و حیساباتی سەرەکی (Financial Metrics)
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
          {/* 1. Buying Details */}
          <TiltCard className="metric-revenue-card">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-medium text-neutral-400 uppercase tracking-wider">تێچووی کڕین (Buying Cost)</p>
                <h3 className="text-2xl font-bold text-white mt-2 font-numeric tracking-tight flex items-baseline gap-1.5">
                  <span className="text-blue-400/80 text-lg font-bold">$</span>
                  <span>{formatNumber(totalBuyingCost)}</span>
                </h3>
              </div>
              <div className="p-2 rounded-xl metric-icon-box">
                <Globe2 className="w-4 h-4 text-blue-400" />
              </div>
            </div>
            <div className="mt-4 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-400 font-numeric">
              <span>{totalCargoTons} تۆن × {formatUSD(buyPricePerTon)}</span>
              <span className="text-neutral-300 font-medium">
                {config.originCountry || config.destinationCity || 'هاوردەکراو'}
              </span>
            </div>
          </TiltCard>

          {/* 2. Selling Revenue */}
          <TiltCard className="metric-card-blue">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-medium text-neutral-400 uppercase tracking-wider">داهاتی فرۆش (Selling Revenue)</p>
                <h3 className="text-2xl font-bold text-white mt-2 font-numeric tracking-tight">
                  {sellPricePerTon > 0 ? (
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-blue-400/80 text-lg font-bold">$</span>
                      <span>{formatNumber(expectedTotalRevenue)}</span>
                    </span>
                  ) : (
                    'دیارینەکراوە'
                  )}
                </h3>
              </div>
              <div className="p-2 rounded-xl metric-icon-box">
                <TrendingUp className="w-4 h-4 text-blue-400" />
              </div>
            </div>
            <div className="mt-4 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-400 font-numeric">
              <span>
                {sellPricePerTon > 0
                  ? `فرۆشتن: ${formatUSD(sellPricePerTon)}/تۆن`
                  : 'نرخی فرۆشتن دیارینەکراوە'}
              </span>
              {sellPricePerTon > 0 && (
                <span className="text-neutral-300 font-semibold">
                  +{formatUSD(grossTradeProfit)} جیاوازی
                </span>
              )}
            </div>
          </TiltCard>

          {/* 3. Cost Iran Side + Cost Iraq Side */}
          <TiltCard className="metric-cost-card">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-medium text-neutral-400 uppercase tracking-wider">کۆی خەرجییەکان (Expenses)</p>
                <h3 className="text-2xl font-bold text-white mt-2 font-numeric tracking-tight flex items-baseline gap-1.5">
                  <span className="text-rose-400/80 text-lg font-bold">$</span>
                  <span>{formatNumber(totalOperatingExpenses)}</span>
                </h3>
              </div>
              <div className="p-2 rounded-xl metric-icon-box">
                <Scale className="w-4 h-4 text-rose-400" />
              </div>
            </div>
            <div className="mt-4 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-400 font-numeric">
              <span>ئێران: {formatUSD(totalIranSpending)}</span>
              <span className="text-neutral-300 font-medium">
                عێراق: {formatUSD(totalIraqSpending)}
              </span>
            </div>
          </TiltCard>

          {/* 4. Net Profit */}
          <TiltCard className="metric-profit-card">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-medium text-neutral-400 uppercase tracking-wider">قازانجی پوختەی مامەڵە (Net)</p>
                <h3
                  className={`text-2xl font-bold mt-2 font-numeric tracking-tight ${
                    sellPricePerTon > 0
                      ? finalNetProfit >= 0
                        ? 'text-emerald-400'
                        : 'text-rose-400'
                      : 'text-white'
                  }`}
                >
                  {sellPricePerTon > 0 ? (
                    <span className="flex items-baseline gap-1.5">
                      <span className={`text-lg font-bold ${finalNetProfit >= 0 ? 'text-emerald-400/80' : 'text-rose-400/80'}`}>$</span>
                      <span>{formatNumber(finalNetProfit)}</span>
                    </span>
                  ) : (
                    'چاوەڕوانی فرۆشتن'
                  )}
                </h3>
              </div>
              <div className="p-2 rounded-xl metric-icon-box">
                <DollarSign className="w-4 h-4 text-emerald-400" />
              </div>
            </div>
            <div className="mt-4 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-400 font-numeric">
              {sellPricePerTon > 0 ? (
                <>
                  <span>قازانجی سەدەهاوردە:</span>
                  <span
                    className={`font-semibold ${
                      finalNetProfit >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {finalNetProfit >= 0 ? '+ قازانج' : '- زیان'}
                  </span>
                </>
              ) : (
                <>
                  <span>کۆی تێچوو تا ئێستا:</span>
                  <span className="text-neutral-300 font-semibold">
                    {formatUSD(totalOverallProjectCost)}
                  </span>
                </>
              )}
            </div>
          </TiltCard>

          {/* 5. Calculate with Partner if there is any */}
          <TiltCard className="metric-card-amber">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-[11px] font-medium text-neutral-400 uppercase tracking-wider">
                  {hasPartner ? `پشکی هاوبەش (%${partnerPercent})` : 'پشکی من (بێ هاوبەش)'}
                </p>
                <h3 className="text-2xl font-bold text-white mt-2 font-numeric tracking-tight">
                  {sellPricePerTon > 0 ? (
                    <span className="flex items-baseline gap-1.5">
                      <span className="text-amber-400/80 text-lg font-bold">$</span>
                      <span>{formatNumber(hasPartner ? partnerProfitShare : myProfitShare)}</span>
                    </span>
                  ) : (
                    'چاوەڕوانی فرۆشتن'
                  )}
                </h3>
              </div>
              <div className="p-2 rounded-xl metric-icon-box">
                {hasPartner ? <Split className="w-4 h-4 text-amber-400" /> : <UserCheck className="w-4 h-4 text-amber-400" />}
              </div>
            </div>
            <div className="mt-4 pt-2.5 border-t border-white/[0.06] flex items-center justify-between text-[11px] text-neutral-400 font-numeric">
              <span>{hasPartner ? `پشکی من (%${myPercent}):` : '١٠٠٪ بۆ خۆت:'}</span>
              <span className="text-neutral-300 font-semibold">
                {sellPricePerTon > 0 ? formatUSD(myProfitShare) : 'چاوەڕوانی فرۆشتن'}
              </span>
            </div>
          </TiltCard>
        </div>
      </div>

      {/* ====================================================
          2. TRUCK & TRANSPORT MANAGEMENT (COLLAPSIBLE SECTION)
          ==================================================== */}
      <div className="space-y-4">
        <div>
          <button
            type="button"
            onClick={() => setIsTruckSectionOpen(!isTruckSectionOpen)}
            className="w-full p-4 sm:p-5 rounded-2xl bg-[#0f1115] hover:bg-[#14171d] border border-white/[0.08] hover:border-white/20 shadow-md flex items-center justify-between gap-4 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/10 text-neutral-300 flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <div className="text-right">
                <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <span>بەڕێوەبردنی بارهەڵگرەکان</span>
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  تۆمارکردن و بەدواداچوونی وردی بارهەڵگرەکانی ئەم مامەڵەیە لە ئێرانەوە بۆ سلێمانی
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#050505] border border-white/10 text-neutral-300 font-numeric font-medium text-xs">
                <span>{trucks.length} بارهەڵگر</span>
                <span className="text-neutral-600">|</span>
                <span>{formatExactTonnage(totalTonsCarried)} لە {formatExactTonnage(totalCargoTons)} تۆن</span>
                <span className="px-1.5 py-0.5 rounded bg-white/10 text-white border border-white/15 text-[10px] font-bold">
                  {Math.min(100, Math.round((totalTonsCarried / (totalCargoTons || 1)) * 100))}%
                </span>
              </span>

              <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-400">
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    isTruckSectionOpen ? 'rotate-180 text-white' : ''
                  }`}
                />
              </div>
            </div>
          </button>
        </div>

        {/* Expandable Section Content */}
        <AnimatePresence>
          {isTruckSectionOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden space-y-4 pt-1"
            >
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl bg-[#0f1115] border border-white/[0.08] shadow-md">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 text-neutral-300">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>زانیاری بارهەڵگرەکان</span>
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/[0.06] text-neutral-300 border border-white/10 font-numeric font-medium">
                        {trucks.length} بارهەڵگر ({formatExactTonnage(totalTonsCarried)} لە {formatExactTonnage(totalCargoTons)} تۆن)
                      </span>
                    </h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      تۆمارکردن و بەدواداچوونی وردی بارهەڵگرەکانی ئەم مامەڵەیە
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                  {/* Export Driver & Truck Information to Excel */}
                  <button
                    onClick={() => {
                      exportTrucksToExcel(truckSearch.trim() ? filteredTrucks : trucks, safeTransaction.name);
                      playSound('success');
                    }}
                    disabled={trucks.length === 0}
                    className="flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#050505] hover:bg-white/10 text-neutral-300 hover:text-emerald-400 border border-white/10 hover:border-emerald-500/30 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed select-none shadow-sm"
                    title="داگرتنی داتای شۆفێر و بارهەڵگرەکان بە فایلی ئێکسڵ"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                    <span>ئێکسڵی شۆفێران</span>
                  </button>

                  <button
                    onClick={handleOpenAddTruck}
                    disabled={isLocked}
                    className={`flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm select-none ${
                      isLocked
                        ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed opacity-50 border border-white/5'
                        : 'bg-white text-black hover:bg-neutral-200 cursor-pointer'
                    }`}
                    title={isLocked ? 'مامەڵەکە قفڵ کراوە - تکایە سەرەتا بیکەوە بۆ دەستکاریکردن' : 'زیادکردنی بارهەڵگرتنی نوێ'}
                  >
                    {isLocked ? <Lock className="w-3.5 h-3.5 text-neutral-500" /> : <Plus className="w-4 h-4 stroke-[2.5]" />}
                    <span>زیادکردنی بارهەڵگرتنی نوێ</span>
                  </button>
                  <button
                    onClick={() => setIsTruckSectionOpen(false)}
                    className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-neutral-300 hover:text-white border border-white/10 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer select-none"
                    title="داخستنی بەشەکە"
                  >
                    <ChevronUp className="w-4 h-4" />
                    <span>داخستن</span>
                  </button>
                </div>
              </div>

              {/* Filter and Search Bar */}
              <div className="p-3.5 rounded-2xl bg-[#0f1115] border border-white/[0.08] flex flex-col md:flex-row gap-3 items-center justify-between shadow-sm">
                <div className="relative w-full md:w-80">
                  <input
                    type="text"
                    value={truckSearch}
                    onChange={(e) => setTruckSearch(e.target.value)}
                    placeholder="گەڕان بەپێی تابلۆ، شۆفێر، نێرەر یان شوێن..."
                    className="w-full bg-[#050505] border border-white/10 rounded-xl px-4 py-2 text-xs text-white placeholder-neutral-500 focus:outline-none focus:border-white/30 pr-10"
                  />
                  <Search className="w-4 h-4 text-neutral-500 absolute right-3 top-1/2 -translate-y-1/2" />
                </div>

                <div className="text-xs text-neutral-400 font-medium font-numeric">
                  کۆی گشتی تۆمارکراو: <span className="text-white font-bold">{trucks.length}</span> بارهەڵگر ({formatExactTonnage(totalTonsCarried)} تۆن)
                </div>
              </div>

              {/* Truck Table */}
              <div className="bg-[#0f1115] rounded-2xl border border-white/[0.08] overflow-hidden shadow-sm">
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="bg-[#050505] border-b border-white/[0.08] text-neutral-400">
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">ژمارەی تابلۆی بارهەڵگر</th>
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">ناوی شۆفێر</th>
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">نێردراوە لەلایەن</th>
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">بڕی بار بە تۆن</th>
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">شوێنی گەیندن / مەبەست</th>
                        <th className="py-3 px-4 font-semibold whitespace-nowrap">بەرواری بارکردن</th>
                        <th className="py-3 px-4 font-semibold text-center whitespace-nowrap">کردارەکان</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {filteredTrucks.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-neutral-500">
                            هیچ بارهەڵگرێک بۆ ئەم مامەڵەیە تۆمار نەکراوە!
                          </td>
                        </tr>
                      ) : (
                        filteredTrucks.map((truck) => {
                          return (
                            <tr key={truck.id} className="hover:bg-white/[0.02] transition-colors">
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.05] border border-white/10 font-mono font-bold text-white text-xs">
                                  <Truck className="w-3.5 h-3.5 text-neutral-400" />
                                  <span>{truck.plateNumber}</span>
                                </div>
                                {truck.notes && (
                                  <div className="text-[10px] text-neutral-500 mt-1 max-w-xs truncate">
                                    {truck.notes}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="font-semibold text-white flex items-center gap-1.5">
                                  <User className="w-3.5 h-3.5 text-neutral-400" />
                                  <span>{truck.driverName}</span>
                                </div>
                              </td>

                              <td className="py-3 px-4 whitespace-nowrap">
                                {truck.sentBy ? (
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-medium text-[11px]">
                                    <Send className="w-3 h-3 text-emerald-400 shrink-0" />
                                    <span>{truck.sentBy}</span>
                                  </span>
                                ) : (
                                  <span className="text-neutral-500">—</span>
                                )}
                              </td>

                              <td className="py-3 px-4 font-bold text-white font-numeric text-sm whitespace-nowrap">
                                {truck.tonsRaw && truck.tonsRaw.trim() !== '' ? truck.tonsRaw.trim() : truck.tonsCarried} تۆن
                              </td>

                              <td className="py-3 px-4 text-neutral-300 whitespace-nowrap">
                                {truck.destination ? (
                                  <div className="flex items-center gap-1.5">
                                    <MapPin className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                                    <span>{truck.destination}</span>
                                  </div>
                                ) : (
                                  <span className="text-neutral-500">—</span>
                                )}
                              </td>

                              <td className="py-3 px-4 text-neutral-400 font-numeric whitespace-nowrap">
                                {truck.dispatchDate}
                              </td>

                              <td className="py-3 px-4 text-center whitespace-nowrap">
                                <div className="flex items-center justify-center gap-1.5">
                                  {isLocked ? (
                                    <span className="p-1.5 rounded-lg text-neutral-600 cursor-not-allowed select-none" title="مامەڵەکە قفڵ کراوە">
                                      <Lock className="w-3.5 h-3.5" />
                                    </span>
                                  ) : (
                                    <>
                                      <button
                                        onClick={() => handleOpenEditTruck(truck)}
                                        className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                                        title="دەستکاریکردن"
                                      >
                                        <Edit2 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        onClick={() => setTruckToDelete(truck)}
                                        className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 border border-rose-500/20 transition-colors cursor-pointer"
                                        title="سڕینەوە"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                    {filteredTrucks.length > 0 && (
                      <tfoot>
                        <tr className="bg-[#050505] font-bold border-t border-white/10 text-neutral-300">
                          <td className="py-3 px-4 text-white">کۆی گشتی ({filteredTrucks.length} بارهەڵگر)</td>
                          <td className="py-3 px-4 text-neutral-500">—</td>
                          <td className="py-3 px-4 text-neutral-500">—</td>
                          <td className="py-3 px-4 text-white font-numeric text-sm">
                            {formatExactTonnage(sumExactDecimals(filteredTrucks.map((t) => t.tonsRaw ?? t.tonsCarried)))} تۆن
                          </td>
                          <td className="py-3 px-4 text-neutral-500">—</td>
                          <td className="py-3 px-4 text-neutral-500">—</td>
                          <td className="py-3 px-4 text-center text-neutral-500">—</td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              </div>

              {/* Sender Tonnage Summary (کۆی تۆنی نێردراو بەپێی نێرەر) */}
              {trucks.length > 0 && (
                <div className="sender-tonnage-summary p-3.5 sm:p-4 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
                    <div className="flex items-center gap-2">
                      <div className="p-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
                        <Send className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <h4 className="text-xs sm:text-sm font-bold text-white">
                          کۆی تۆنی نێردراو بەپێی نێرەر
                        </h4>
                        <p className="text-[10px] text-slate-400">
                          دابەشبوونی کۆی بڕی بار لە نێوان نێرەرەکاندا بۆ ئەم مامەڵەیە
                        </p>
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-numeric">
                      <span className="text-slate-300 font-medium">کۆی گشتی:</span>
                      <span className="font-extrabold text-amber-400">
                        {formatExactTonnage(senderTonnageSummary.grandTotalTons)} تۆن
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/[0.06] text-slate-300 border border-white/10">
                        {senderTonnageSummary.grandTotalTrucks} بارهەڵگر
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {senderTonnageSummary.items.map((item) => {
                      const isActiveFilter =
                        !item.isUnspecified &&
                        truckSearch.trim().toLowerCase() === item.name.toLowerCase();

                      return (
                        <button
                          key={item.isUnspecified ? '__unspecified__' : item.name}
                          type="button"
                          onClick={() => {
                            if (item.isUnspecified) return;
                            setTruckSearch(isActiveFilter ? '' : item.name);
                          }}
                          title={
                            item.isUnspecified
                              ? 'بارهەڵگرەکانی بێ ناوی نێرەر'
                              : isActiveFilter
                              ? 'لابردنی فلتەری نێرەر'
                              : `فلتەرکردنی بارهەڵگرەکانی ${item.name}`
                          }
                          className={`sender-tonnage-pill flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs transition-all ${
                            item.isUnspecified
                              ? 'opacity-80 cursor-default'
                              : 'cursor-pointer'
                          } ${isActiveFilter ? 'is-active' : ''}`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`font-bold truncate ${
                                item.isUnspecified ? 'text-slate-400' : 'text-white'
                              }`}
                            >
                              {item.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium font-numeric bg-white/[0.06] text-slate-300 border border-white/10 shrink-0">
                              {item.truckCount} بارهەڵگر
                            </span>
                          </div>

                          <span
                            className={`font-extrabold font-numeric whitespace-nowrap ${
                              item.isUnspecified ? 'text-amber-300' : 'text-emerald-400'
                            }`}
                          >
                            {formatExactTonnage(item.totalTons)} تۆن
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ====================================================
          3. EXPENSES & PARTNER ACCOUNTING (COLLAPSIBLE SECTION)
          ==================================================== */}
      <div className="space-y-4">
        <div>
          <button
            type="button"
            onClick={() => setIsExpenseSectionOpen(!isExpenseSectionOpen)}
            className="w-full p-4 sm:p-5 rounded-2xl bg-[#0f1115] hover:bg-[#14171d] border border-white/[0.08] hover:border-white/20 shadow-md flex items-center justify-between gap-4 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-white/[0.04] border border-white/10 text-neutral-300 flex items-center justify-center shrink-0">
                <Scale className="w-5 h-5" />
              </div>
              <div className="text-right">
                <h3 className="text-base sm:text-lg font-bold text-white flex items-center gap-2">
                  <span>خەرجییەکانی ئێران و عێراق و حیساباتی شەراکەت</span>
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  تێچووی گواستنەوەی ئێران و ترانزێت + گومرگ و خەرجی ناوخۆی عێراق و دابەشکردنی قازانج
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#050505] border border-white/10 text-neutral-300 font-numeric font-medium text-xs">
                <span>کۆی گشتی: {formatUSD(totalOperatingExpenses)}</span>
                <span className="text-neutral-600">|</span>
                <span className="text-neutral-300 text-[11px]">🇮🇷 {formatUSD(totalIranSpending)}</span>
                <span className="text-neutral-300 text-[11px]">🇮🇶 {formatUSD(totalIraqSpending)}</span>
              </span>

              <div className="w-8 h-8 rounded-lg bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-400">
                <ChevronDown
                  className={`w-4 h-4 transition-transform duration-200 ${
                    isExpenseSectionOpen ? 'rotate-180 text-white' : ''
                  }`}
                />
              </div>
            </div>
          </button>
        </div>

        {/* Expandable Section Content */}
        <AnimatePresence>
          {isExpenseSectionOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden space-y-4 pt-1"
            >
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Cost Iran Side & Cost Iraq Side (2 Cols) */}
                <div className="lg:col-span-2 space-y-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 p-4 sm:p-5 rounded-2xl bg-[#0f1115] border border-white/[0.08] shadow-md">
                    <div className="flex items-center gap-3">
                      <div className="p-2 rounded-xl bg-white/[0.04] border border-white/10 text-neutral-300">
                        <Scale className="w-4 h-4" />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-white">
                          خەرجییەکانی ئێران و عێراق
                        </h3>
                        <p className="text-xs text-neutral-400 mt-0.5">
                          تێچووی گواستنەوەی ئێران و ترانزێت + گومرگ و خەرجی ناوخۆی عێراق
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {/* Excel Export Button for Expenses (Two Tables: Iran & Iraq) */}
                      <button
                        onClick={() => {
                          exportExpensesToExcel(expenses, safeTransaction.name);
                          playSound('success');
                        }}
                        disabled={expenses.length === 0}
                        className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#050505] hover:bg-white/10 text-neutral-300 hover:text-emerald-400 border border-white/10 hover:border-emerald-500/30 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed select-none shadow-sm"
                        title="داگرتنی خەرجییەکان بە فایلی ئێکسڵ (دوو خشتە: ئێران و عێراق)"
                      >
                        <FileSpreadsheet className="w-4 h-4 text-emerald-400" />
                        <span>ئێکسڵی خەرجییەکان</span>
                      </button>

                      <button
                        onClick={() => handleOpenAddExpense('iran')}
                        disabled={isLocked}
                        className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-sm select-none ${
                          isLocked
                            ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed opacity-50 border border-white/5'
                            : 'bg-white text-black hover:bg-neutral-200 cursor-pointer'
                        }`}
                        title={isLocked ? 'مامەڵەکە قفڵ کراوە' : 'خەرجی ئێران'}
                      >
                        {isLocked ? <Lock className="w-3.5 h-3.5 text-neutral-500" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
                        <span>خەرجی ئێران</span>
                      </button>
                      <button
                        onClick={() => handleOpenAddExpense('iraq')}
                        disabled={isLocked}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm select-none ${
                          isLocked
                            ? 'bg-neutral-800/60 text-neutral-500 cursor-not-allowed opacity-50 border border-white/5'
                            : 'bg-white/[0.06] hover:bg-white/10 border border-white/15 text-white cursor-pointer'
                        }`}
                        title={isLocked ? 'مامەڵەکە قفڵ کراوە' : 'خەرجی عێراق'}
                      >
                        {isLocked ? <Lock className="w-3.5 h-3.5 text-neutral-500" /> : <Plus className="w-3.5 h-3.5 stroke-[2.5]" />}
                        <span>خەرجی عێراق</span>
                      </button>
                      <button
                        onClick={() => setIsExpenseSectionOpen(false)}
                        className="px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] text-neutral-300 hover:text-white text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer border border-white/10 select-none"
                        title="داخستنی بەشەکە"
                      >
                        <ChevronUp className="w-4 h-4" />
                        <span>داخستن</span>
                      </button>
                    </div>
                  </div>

                  {/* Region Tabs (Minimalist Segmented Control) */}
                  <div className="flex items-center justify-between p-1 bg-[#050505] rounded-xl border border-white/[0.08] text-xs overflow-x-auto scrollbar-none">
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => setActiveExpenseTab('all')}
                        className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors cursor-pointer font-medium ${
                          activeExpenseTab === 'all'
                            ? 'bg-white/10 text-white font-bold border border-white/15'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        هەموو خەرجییەکان ({formatUSD(totalOperatingExpenses)})
                      </button>
                      <button
                        onClick={() => setActiveExpenseTab('iran')}
                        className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors cursor-pointer font-medium ${
                          activeExpenseTab === 'iran'
                            ? 'bg-white/10 text-white font-bold border border-white/15'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        🇮🇷 لقی ئێران ({formatUSD(totalIranSpending)})
                      </button>
                      <button
                        onClick={() => setActiveExpenseTab('iraq')}
                        className={`whitespace-nowrap px-3 py-1.5 rounded-lg transition-colors cursor-pointer font-medium ${
                          activeExpenseTab === 'iraq'
                            ? 'bg-white/10 text-white font-bold border border-white/15'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        🇮🇶 لقی عێراق ({formatUSD(totalIraqSpending)})
                      </button>
                    </div>
                  </div>

                  {/* Expenses Table */}
                  <div className="bg-[#0f1115] rounded-2xl border border-white/[0.08] overflow-hidden shadow-sm">
                    <div className="overflow-x-auto">
                      <table className="w-full text-right text-xs">
                        <thead>
                          <tr className="bg-[#050505] border-b border-white/[0.08] text-neutral-400">
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">خەرجی (لق)</th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">بڕ بە دۆلار ($)</th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">بەروار</th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">دراوە لەلایەن</th>
                            <th className="py-3 px-4 font-semibold whitespace-nowrap">نێردراوە بۆ</th>
                            <th className="py-3 px-4 font-semibold text-center whitespace-nowrap">کردارەکان</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.04]">
                          {filteredExpenses.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-10 text-center text-neutral-500">
                                هیچ خەرجییەک بۆ ئەم بەشە تۆمار نەکراوە!
                              </td>
                            </tr>
                          ) : (
                            filteredExpenses.map((expense) => {
                              return (
                                <tr key={expense.id} className="hover:bg-white/[0.02] transition-colors">
                                  <td className="py-3 px-4">
                                    <div className="font-semibold text-white flex items-center gap-1.5">
                                      <span className="text-base">{expense.region === 'iran' ? '🇮🇷' : '🇮🇶'}</span>
                                      <span>{expense.title || (expense.region === 'iran' ? 'خەرجی ئێران' : 'خەرجی عێراق')}</span>
                                    </div>
                                    {expense.region === 'iran' && expense.amountLocal ? (
                                      <div className="text-[10px] text-neutral-300 font-numeric mt-1 flex items-center gap-1.5 flex-wrap">
                                        <span className="px-1.5 py-0.5 rounded bg-white/[0.05] border border-white/10 font-bold">
                                          {formatNumber(expense.amountLocal)} تمەن
                                        </span>
                                        {expense.exchangeRate ? (
                                          <span className="text-neutral-400">
                                            (صەرف: {formatNumber(expense.exchangeRate)})
                                          </span>
                                        ) : null}
                                      </div>
                                    ) : null}
                                    {expense.region === 'iraq' && expense.amountLocal ? (
                                      <div className="text-[10px] text-neutral-300 font-numeric mt-1">
                                        {formatNumber(expense.amountLocal)} دینار
                                      </div>
                                    ) : null}
                                    {expense.notes && (
                                      <div className="text-[10px] text-neutral-400 mt-1">
                                        {expense.notes}
                                      </div>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 font-bold text-white font-numeric text-sm whitespace-nowrap">
                                    {formatUSD(expense.amountUSD)}
                                  </td>
                                  <td className="py-3 px-4 text-neutral-400 font-numeric whitespace-nowrap">
                                    {expense.date}
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    <span
                                      className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                        expense.paidBy === 'partner'
                                          ? 'bg-white/10 text-neutral-200 border-white/20'
                                          : expense.paidBy === 'me'
                                          ? 'bg-white/[0.05] text-neutral-300 border-white/10'
                                          : 'bg-white/[0.05] text-neutral-300 border-white/10'
                                      }`}
                                    >
                                      {expense.paidBy === 'partner'
                                        ? 'شەریک / هاوبەش'
                                        : expense.paidBy === 'me'
                                        ? 'لەلایەن منەوە'
                                        : 'هاوبەش'}
                                    </span>
                                  </td>
                                  <td className="py-3 px-4 whitespace-nowrap">
                                    {expense.sentTo ? (
                                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-cyan-300 font-medium text-[11px]">
                                        <UserCheck className="w-3 h-3 text-cyan-400 shrink-0" />
                                        <span>{expense.sentTo}</span>
                                      </span>
                                    ) : (
                                      <span className="text-neutral-500">—</span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 text-center whitespace-nowrap">
                                    <div className="flex items-center justify-center gap-1.5">
                                      {isLocked ? (
                                        <span className="p-1.5 rounded-lg text-neutral-600 cursor-not-allowed select-none" title="مامەڵەکە قفڵ کراوە">
                                          <Lock className="w-3.5 h-3.5" />
                                        </span>
                                      ) : (
                                        <>
                                          <button
                                            onClick={() => handleOpenEditExpense(expense)}
                                            className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                                            title="دەستکاریکردن"
                                          >
                                            <Edit2 className="w-3.5 h-3.5" />
                                          </button>
                                          <button
                                            onClick={() => setExpenseToDelete(expense)}
                                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 hover:text-rose-300 border border-rose-500/20 transition-colors cursor-pointer"
                                            title="سڕینەوە"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Expense Recipient Summary (کۆی پارەی نێردراو بەپێی کەسەکان) */}
                  {expenses.length > 0 && (
                    <div className="expense-recipient-summary p-3.5 sm:p-4 rounded-xl space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.07]">
                        <div className="flex items-center gap-2">
                          <div className="p-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 text-cyan-400 shrink-0">
                            <UserCheck className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <h4 className="text-xs sm:text-sm font-bold text-white">
                              کۆی پارەی نێردراو بەپێی کەسەکان
                            </h4>
                            <p className="text-[10px] text-slate-400">
                              کۆی گشتی خەرجییە تۆمارکراوەکان بۆ هەر وەرگرێک لەم مامەڵەیەدا
                            </p>
                          </div>
                        </div>

                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs font-numeric">
                          <span className="text-slate-300 font-medium">کۆی گشتی:</span>
                          <span className="font-extrabold text-amber-400">
                            {formatUSD(expenseRecipientSummary.grandTotalUSD)}
                          </span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/[0.06] text-slate-300 border border-white/10">
                            {expenseRecipientSummary.grandTotalCount} خەرجی
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {expenseRecipientSummary.items.map((item) => {
                          const isActiveFilter =
                            !item.isUnspecified &&
                            selectedRecipientFilter.toLowerCase() === item.name.toLowerCase();

                          return (
                            <button
                              key={item.isUnspecified ? '__unspecified__' : item.name}
                              type="button"
                              onClick={() => {
                                if (item.isUnspecified) return;
                                setSelectedRecipientFilter(isActiveFilter ? '' : item.name);
                              }}
                              title={
                                item.isUnspecified
                                  ? 'خەرجییەکانی بێ ناوی وەرگر'
                                  : isActiveFilter
                                  ? 'لابردنی فلتەری وەرگر'
                                  : `فلتەرکردنی خەرجییەکانی ${item.name}`
                              }
                              className={`expense-recipient-pill flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-xs transition-all ${
                                item.isUnspecified ? 'opacity-80 cursor-default' : 'cursor-pointer'
                              } ${isActiveFilter ? 'is-active' : ''}`}
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <span
                                  className={`font-bold truncate ${
                                    item.isUnspecified ? 'text-slate-400' : 'text-white'
                                  }`}
                                >
                                  {item.name}
                                </span>
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium font-numeric bg-white/[0.06] text-slate-300 border border-white/10 shrink-0">
                                  {item.count} خەرجی
                                </span>
                              </div>

                              <div className="text-left">
                                <span
                                  className={`font-extrabold font-numeric whitespace-nowrap block ${
                                    item.isUnspecified ? 'text-amber-300' : 'text-emerald-400'
                                  }`}
                                >
                                  {formatUSD(item.totalUSD)}
                                </span>
                                {(item.totalIranToman > 0 || item.totalIraqIQD > 0) && (
                                  <span className="text-[10px] text-slate-400 font-numeric whitespace-nowrap block">
                                    {item.totalIranToman > 0
                                      ? `${formatNumber(item.totalIranToman)} تمەن`
                                      : ''}
                                    {item.totalIranToman > 0 && item.totalIraqIQD > 0 ? ' • ' : ''}
                                    {item.totalIraqIQD > 0
                                      ? `${formatNumber(item.totalIraqIQD)} د.ع`
                                      : ''}
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Calculate with Partner Waterfall (1 Col - Minimalist Dark) */}
                <div className="space-y-4">
                  <div className="p-5 rounded-2xl bg-[#0f1115] border border-white/[0.08] space-y-4 shadow-sm">
                    <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-white/[0.04] border border-white/10 flex items-center justify-center text-neutral-300">
                          {hasPartner ? <Split className="w-4 h-4" /> : <UserCheck className="w-4 h-4" />}
                        </div>
                        <div>
                          <h4 className="text-sm font-bold text-white">
                            {hasPartner ? 'حیساباتی شەراکەت' : 'حیساباتی مامەڵەی سەربەخۆ'}
                          </h4>
                          <p className="text-[11px] text-neutral-400">
                            {hasPartner ? 'Partner Profit Sharing' : 'Solo Transaction (No Partner)'}
                          </p>
                        </div>
                      </div>

                      {hasPartner ? (
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-white/10 text-neutral-200 border border-white/15 font-numeric">
                          %{partnerPercent} / %{myPercent}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-white/[0.06] text-neutral-300 border border-white/10 font-numeric">
                          ١٠٠٪ بۆ من
                        </span>
                      )}
                    </div>

                    {/* Waterfall Breakdown */}
                    <div className="space-y-2 text-xs">
                      <div className="flex justify-between items-center py-1">
                        <span className="text-neutral-400">کۆی داهاتی فرۆش ({totalCargoTons} تۆن):</span>
                        <span className="font-bold text-white font-numeric">{formatUSD(expectedTotalRevenue)}</span>
                      </div>

                      <div className="flex justify-between items-center py-1 text-neutral-300">
                        <span>- تێچووی کڕین{config.originCountry ? ` لە ${config.originCountry}` : ''}:</span>
                        <span className="font-bold font-numeric text-rose-400">-{formatUSD(totalBuyingCost)}</span>
                      </div>

                      <div className="flex justify-between items-center py-1 text-neutral-300">
                        <span>- خەرجییەکانی گواستنەوەی ئێران:</span>
                        <span className="font-bold font-numeric text-rose-400">-{formatUSD(totalIranSpending)}</span>
                      </div>

                      <div className="flex justify-between items-center py-1 text-neutral-300">
                        <span>- خەرجییەکانی ناوخۆی عێراق:</span>
                        <span className="font-bold font-numeric text-rose-400">-{formatUSD(totalIraqSpending)}</span>
                      </div>

                      <div className="h-[1px] bg-white/[0.08] my-2" />

                      <div className="flex justify-between items-center py-1 text-sm font-bold">
                        <span className="text-white">قازانجی پوختەی ماوە:</span>
                        <span className={`${sellPricePerTon > 0 ? (finalNetProfit >= 0 ? 'text-emerald-400' : 'text-rose-400') : 'text-white'} font-numeric`}>
                          {sellPricePerTon > 0 ? formatUSD(finalNetProfit) : 'چاوەڕوانی فرۆشتن'}
                        </span>
                      </div>
                    </div>

                    {/* Split Breakdown / Partner details */}
                    {hasPartner ? (
                      <>
                        <div className="p-3.5 rounded-xl bg-[#050505] border border-white/[0.08] space-y-2.5">
                          <div className="flex justify-between items-center text-xs">
                            <div>
                              <div className="font-bold text-white">{config.partnerName || 'هاوبەش'}</div>
                              <div className="text-[11px] text-neutral-400 font-numeric">پشکی قازانج (%{partnerPercent})</div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-white font-numeric text-sm">
                                {sellPricePerTon > 0 ? formatUSD(partnerProfitShare) : 'چاوەڕوانی فرۆشتن'}
                              </div>
                            </div>
                          </div>

                          <div className="h-[1px] bg-white/[0.06]" />

                          <div className="flex justify-between items-center text-xs">
                            <div>
                              <div className="font-bold text-white">پشکی من (My Share)</div>
                              <div className="text-[11px] text-neutral-400 font-numeric">پشکی قازانج (%{myPercent})</div>
                            </div>
                            <div className="text-right">
                              <div className="font-bold text-white font-numeric text-sm">
                                {sellPricePerTon > 0 ? formatUSD(myProfitShare) : 'چاوەڕوانی فرۆشتن'}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="p-3 rounded-xl bg-[#050505] border border-white/[0.08] text-[11px] space-y-2">
                          <div className="text-neutral-400 font-medium flex items-center justify-between">
                            <span>خەرجی دراو لەلایەن هاوبەش:</span>
                            <span className="text-white font-numeric font-bold">{formatUSD(expensesPaidByPartner)}</span>
                          </div>
                          <div className="text-neutral-400 font-medium flex items-center justify-between">
                            <span>خەرجی دراو لەلایەن من:</span>
                            <span className="text-white font-numeric font-bold">{formatUSD(expensesPaidByMe)}</span>
                          </div>

                          <div className="h-[1px] bg-white/[0.06] my-1" />

                          <div className="flex items-center justify-between font-bold text-xs pt-1">
                            <span className="text-white">کۆی شایستەی هاوبەش:</span>
                            <span className="text-emerald-400 font-numeric">
                              {sellPricePerTon > 0 ? formatUSD(netDueToPartner) : formatUSD(expensesPaidByPartner)}
                            </span>
                          </div>
                        </div>
                      </>
                    ) : (
                      <div className="p-4 rounded-xl bg-[#050505] border border-white/[0.08] text-center space-y-2">
                        <p className="text-xs text-neutral-400">
                          ئەم مامەڵەیە شەراکەتی تێدانییە و تەواوی قازانجی پوخت بۆ خۆت پاشەکەوت دەبێت.
                        </p>
                        <div className="text-xl font-bold text-white font-numeric">
                          {formatUSD(myProfitShare)}
                        </div>
                        <button
                          onClick={() => {
                            if (isLocked) {
                              showToast('مامەڵەکە قفڵ کراوە - تکایە سەرەتا بیکەوە بۆ دەستکاریکردن', 'warning');
                              return;
                            }
                            setEditTransactionForm({
                              ...config,
                              hasPartner: true,
                            });
                            setIsEditTransactionModalOpen(true);
                          }}
                          disabled={isLocked}
                          className={`text-xs underline pt-1 transition-colors select-none ${
                            isLocked
                              ? 'text-neutral-600 cursor-not-allowed opacity-50'
                              : 'text-neutral-300 hover:text-white cursor-pointer'
                          }`}
                        >
                          + زیادکردنی شەراکەت بۆ ئەم مامەڵەیە
                        </button>
                      </div>
                    )}

                    {/* Quick Actions */}
                    <div className="space-y-2 pt-1">
                      <button
                        onClick={handleCopySummary}
                        className="w-full flex items-center justify-center gap-2 py-2 px-4 rounded-xl bg-white text-black hover:bg-neutral-200 text-xs font-bold shadow-sm cursor-pointer transition-colors"
                      >
                        <Copy className="w-4 h-4" />
                        <span>{copiedSummary ? 'کۆپیکرا بۆ کلیپبۆرد!' : 'کۆپیکردنی پوختەی ئەم مامەڵەیە'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ====================================================
            BOTTOM CENTER ACTION: TRANSACTION COMPLETION & LOCK
            ==================================================== */}
        <div className="mt-12 mb-8 pt-8 border-t border-white/[0.08] flex flex-col items-center justify-center gap-3 select-none">
          {activeTransaction.status === 'completed' ? (
            <div className={`flex flex-col sm:flex-row items-center gap-2.5 p-2 rounded-2xl sm:rounded-full border shadow-2xl backdrop-blur-xl max-w-full transition-colors ${
              isLocked
                ? 'bg-[#0a1612]/90 border-emerald-500/40 shadow-emerald-950/40'
                : 'bg-[#1a140a]/90 border-amber-500/40 shadow-amber-950/40'
            }`}>
              <div className="flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl sm:rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs sm:text-sm font-bold shadow-sm shadow-emerald-950/40 w-full sm:w-auto text-center">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>مامەڵەکە تەواو بووە (تەواوکراو) ✓</span>
              </div>
              <button
                type="button"
                onClick={handleToggleEditLock}
                disabled={isCloudSyncing}
                className={`flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl sm:rounded-full border text-xs sm:text-sm font-semibold transition-all cursor-pointer w-full sm:w-auto shadow-sm ${
                  isLocked
                    ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/35'
                    : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-500/40'
                }`}
                title={isLocked ? 'کردنەوەی مامەڵە بۆ دەستکاریکردن' : 'قفڵکردنەوەی مامەڵە'}
              >
                {isLocked ? (
                  <>
                    <Unlock className="w-3.5 h-3.5 text-amber-400" />
                    <span>🔓 کردنەوەی مامەڵە بۆ دەستکاریکردن</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3.5 h-3.5 text-emerald-400" />
                    <span>🔒 قفڵکردنەوەی مامەڵە</span>
                  </>
                )}
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleTransactionStatus}
              disabled={isCloudSyncing}
              className="flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#05140d]/90 hover:bg-emerald-950/70 text-emerald-400 hover:text-emerald-300 border border-emerald-500/50 hover:border-emerald-400 text-xs sm:text-sm font-bold transition-all shadow-xl shadow-emerald-950/40 hover:scale-[1.03] active:scale-[0.98] cursor-pointer"
              title="دیاریکردنی ئەم مامەڵەیە وەک تەواوبوو لە دوای یەکلاکردنەوەی هەموو بڕەکان"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 stroke-[2.2]" />
              <span>تەواو بوونی مامەڵە</span>
            </button>
          )}
          <div className="flex items-center gap-2 flex-wrap justify-center text-[11px] text-neutral-400 text-center">
            <span>
              {activeTransaction.status === 'completed'
                ? isLocked
                  ? 'ئەم مامەڵەیە بە تەواوکراو دیاری کراوە و قفڵ کراوە لە داتابەیس'
                  : 'دۆخی دەستکاریکردن کارایە: دەتوانیت ژمارەکان و خەرجییەکان چاک بکەیتەوە'
                : 'لەکاتی یەکلاکردنەوەی تەواوی بڕەکان، خەرجی و شەراکەت کلیک بکە'}
            </span>
            {activeTransaction.status === 'completed' && (
              <button
                type="button"
                onClick={handleToggleTransactionStatus}
                disabled={isCloudSyncing}
                className="text-neutral-500 hover:text-neutral-300 underline transition-colors cursor-pointer mr-1"
                title="گەڕاندنەوەی دۆخی ئەم مامەڵەیە بۆ مامەڵەی نا-تەواو"
              >
                (گەڕاندنەوە بۆ دۆخی چالاک / Active)
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
      </>
      )}

      {/* ====================================================
          MODAL: CREATE NEW TRANSACTION
          ==================================================== */}
      <AnimatePresence>
        {isNewTransactionModalOpen && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsNewTransactionModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#0f1115] border border-white/10 rounded-2xl p-4 sm:p-6 shadow-2xl z-10 max-h-[92vh] overflow-y-auto my-2 sm:my-auto"
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] mb-5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-white/[0.05] text-white border border-white/10">
                    <Sparkles className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">دروستکردنی مامەڵەی نوێ</h3>
                    <p className="text-xs text-neutral-400">دیاریکردنی ناو، نرخەکانی کڕین، فرۆشتن و شەراکەت</p>
                  </div>
                </div>

                <button
                  onClick={() => setIsNewTransactionModalOpen(false)}
                  className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleCreateTransaction} className="space-y-4 text-xs">
                {/* 1. Transaction Name (Mandatory) */}
                <div>
                  <label className="block text-neutral-200 font-bold mb-1">
                    ناوی کاڵا <span className="text-rose-400">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="ناوی کاڵا بنووسە (نموونە: گەنمەشامی، وەجبەی دووەم)"
                    value={newTransactionForm.name}
                    onChange={(e) =>
                      setNewTransactionForm({ ...newTransactionForm, name: e.target.value })
                    }
                    className="w-full bg-[#050505] border border-white/15 rounded-xl px-3.5 py-2.5 text-white font-semibold placeholder-neutral-500 focus:outline-none focus:border-white/35"
                  />
                </div>

                {/* 2. Buying Details */}
                <div className="pt-2 border-t border-white/[0.08]">
                  <span className="font-bold text-neutral-200 block mb-2">زانیاری کڕین (Buying Details):</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-neutral-300 font-medium mb-1">بڕی بار بە تۆن</label>
                      <input
                        type="number"
                        step="any"
                        placeholder="نموونە: 200"
                        value={newTransactionForm.totalTons}
                        onChange={(e) =>
                          setNewTransactionForm({ ...newTransactionForm, totalTons: e.target.value })
                        }
                        className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                      />
                    </div>
                    <div>
                      <label className="block text-neutral-300 font-medium mb-1">نرخی کڕین ($/تۆن)</label>
                      <input
                        type="number"
                        step="any"
                        placeholder="نموونە: 220"
                        value={newTransactionForm.buyPricePerTonUSD}
                        onChange={(e) =>
                          setNewTransactionForm({
                            ...newTransactionForm,
                            buyPricePerTonUSD: e.target.value,
                          })
                        }
                        className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                      />
                    </div>
                  </div>
                </div>

                {/* 3. Selling Informations */}
                <div className="pt-2 border-t border-white/[0.08]">
                  <span className="font-bold text-neutral-200 block mb-2">زانیاری فرۆشتن (Selling Informations):</span>
                  <div>
                    <label className="block text-neutral-300 font-medium mb-1">
                      نرخی فرۆشتن ($/تۆن) <span className="text-neutral-500 font-normal text-[11px]">(ئارەزوومەندانە / Optional)</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      placeholder="دیاری نەکراوە (بەتاڵ بێت = None)"
                      value={newTransactionForm.sellingPricePerTonUSD}
                      onChange={(e) =>
                        setNewTransactionForm({
                          ...newTransactionForm,
                          sellingPricePerTonUSD: e.target.value,
                        })
                      }
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>
                </div>

                {/* 4. Partner Calculation if any */}
                <div className="pt-2 border-t border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between bg-[#050505] p-3 rounded-xl border border-white/[0.08]">
                    <div>
                      <span className="font-bold text-white block">حیساباتی شەراکەت (Partner Calculation)</span>
                      <span className="text-[11px] text-neutral-400">ئایا ئەم مامەڵەیە شەراکەت/هاوبەشی تێدایە؟</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newTransactionForm.hasPartner}
                        onChange={(e) =>
                          setNewTransactionForm({ ...newTransactionForm, hasPartner: e.target.checked })
                        }
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-neutral-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-white after:peer-checked:bg-black cursor-pointer" />
                    </label>
                  </div>

                  {newTransactionForm.hasPartner && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#050505] border border-white/10">
                      <div>
                        <label className="block text-neutral-300 font-medium mb-1">ناوی هاوبەش / شەریک</label>
                        <input
                          type="text"
                          placeholder="ناوی هاوبەش بنووسە..."
                          value={newTransactionForm.partnerName}
                          onChange={(e) =>
                            setNewTransactionForm({
                              ...newTransactionForm,
                              partnerName: e.target.value,
                            })
                          }
                          className="w-full bg-[#0f1115] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-300 font-medium mb-1">
                          ڕێژەی پشکی هاوبەش (%): {newTransactionForm.partnerSharePercent || 50}%
                        </label>
                        <input
                          type="range"
                          min="1"
                          max="99"
                          value={newTransactionForm.partnerSharePercent || '50'}
                          onChange={(e) =>
                            setNewTransactionForm({
                              ...newTransactionForm,
                              partnerSharePercent: e.target.value,
                            })
                          }
                          className="w-full accent-white cursor-pointer mt-2"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setIsNewTransactionModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 font-medium transition-colors cursor-pointer border border-white/[0.08]"
                  >
                    پەشیمانبوونەوە
                  </button>
                  <button
                    type="submit"
                    disabled={isCreatingTransaction}
                    className="px-5 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 disabled:opacity-50 font-bold transition-colors shadow-sm cursor-pointer flex items-center gap-2"
                  >
                    {isCreatingTransaction ? (
                      <>
                        <span className="w-3.5 h-3.5 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                        <span>تۆمارکردن لە داتابەیس...</span>
                      </>
                    ) : (
                      <span>دروستکردن و تۆمارکردن</span>
                    )}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ====================================================
          MODAL: EDIT CURRENT TRANSACTION SETTINGS
          ==================================================== */}
      <AnimatePresence>
        {isEditTransactionModalOpen && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsEditTransactionModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#0f1115] border border-white/10 rounded-2xl p-4 sm:p-6 shadow-2xl z-10 max-h-[92vh] overflow-y-auto my-2 sm:my-auto"
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] mb-5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-white/[0.05] text-white border border-white/10">
                    <Settings className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">دەستکاریکردنی ئەم مامەڵەیە</h3>
                    <p className="text-xs text-neutral-400">ناوی مامەڵە، نرخەکان و شەراکەت</p>
                  </div>
                </div>

                <button
                  onClick={() => setIsEditTransactionModalOpen(false)}
                  className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveEditTransaction} className="space-y-4 text-xs">
                {/* Transaction Name */}
                <div>
                  <label className="block text-neutral-200 font-bold mb-1">ناوی کاڵا</label>
                  <input
                    type="text"
                    required
                    value={editTransactionName}
                    onChange={(e) => setEditTransactionName(e.target.value)}
                    className="w-full bg-[#050505] border border-white/15 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:border-white/35"
                  />
                </div>

                {/* Tons & Buy Price */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">بڕ بە تۆن</label>
                    <input
                      type="number"
                      required
                      value={editTransactionForm.totalTons}
                      onChange={(e) =>
                        setEditTransactionForm({
                          ...editTransactionForm,
                          totalTons: Number(e.target.value),
                        })
                      }
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">نرخی کڕین ($/تۆن)</label>
                    <input
                      type="number"
                      required
                      value={editTransactionForm.buyPricePerTonUSD}
                      onChange={(e) =>
                        setEditTransactionForm({
                          ...editTransactionForm,
                          buyPricePerTonUSD: Number(e.target.value),
                        })
                      }
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>
                </div>

                {/* Sell Price (Optional) */}
                <div>
                  <label className="block text-neutral-300 font-semibold mb-1">
                    نرخی فرۆشتن ($/تۆن) <span className="text-neutral-500 font-normal text-[11px]">(ئارەزوومەندانە / Optional)</span>
                  </label>
                  <input
                    type="number"
                    step="any"
                    placeholder="دیاری نەکراوە (بەتاڵ بێت = None)"
                    value={editTransactionForm.sellingPricePerTonUSD || ''}
                    onChange={(e) =>
                      setEditTransactionForm({
                        ...editTransactionForm,
                        sellingPricePerTonUSD: Number(e.target.value) || 0,
                      })
                    }
                    className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white font-numeric placeholder-neutral-500 focus:outline-none focus:border-white/30"
                  />
                </div>

                {/* Partner Settings */}
                <div className="pt-2 border-t border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between bg-[#050505] p-3 rounded-xl border border-white/[0.08]">
                    <div>
                      <span className="font-bold text-white block">حیساباتی شەراکەت</span>
                      <span className="text-[11px] text-neutral-400">ئایا شەراکەتی تێدایە؟</span>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editTransactionForm.hasPartner !== false}
                        onChange={(e) =>
                          setEditTransactionForm({
                            ...editTransactionForm,
                            hasPartner: e.target.checked,
                          })
                        }
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-neutral-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-neutral-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-white after:peer-checked:bg-black" />
                    </label>
                  </div>

                  {editTransactionForm.hasPartner !== false && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-[#050505] border border-white/10">
                      <div>
                        <label className="block text-neutral-300 font-medium mb-1">ناوی هاوبەش</label>
                        <input
                          type="text"
                          value={editTransactionForm.partnerName}
                          onChange={(e) =>
                            setEditTransactionForm({
                              ...editTransactionForm,
                              partnerName: e.target.value,
                            })
                          }
                          className="w-full bg-[#0f1115] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-white/30"
                        />
                      </div>
                      <div>
                        <label className="block text-neutral-300 font-medium mb-1">
                          ڕێژەی پشکی هاوبەش (%): {editTransactionForm.partnerSharePercent}%
                        </label>
                        <input
                          type="range"
                          min="1"
                          max="99"
                          value={editTransactionForm.partnerSharePercent}
                          onChange={(e) =>
                            setEditTransactionForm({
                              ...editTransactionForm,
                              partnerSharePercent: Number(e.target.value),
                            })
                          }
                          className="w-full accent-white cursor-pointer mt-2"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setIsEditTransactionModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 font-medium transition-colors cursor-pointer border border-white/[0.08]"
                  >
                    پەشیمانبوونەوە
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 font-bold transition-colors shadow-sm cursor-pointer"
                  >
                    پاشەکەوتکردن
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ====================================================
          MODAL: ADD / EDIT TRUCK
          ==================================================== */}
      <AnimatePresence>
        {isTruckModalOpen && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsTruckModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#0f1115] border border-white/10 rounded-2xl p-4 sm:p-6 shadow-2xl z-10 max-h-[92vh] overflow-y-auto my-2 sm:my-auto"
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] mb-5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-white/[0.05] text-white border border-white/10">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">
                      {editingTruck ? 'دەستکاریکردنی بارهەڵگر' : 'زیادکردنی بارهەڵگری نوێ'}
                    </h3>
                    <p className="text-xs text-neutral-400">بۆ مامەڵەی: {safeTransaction.name}</p>
                  </div>
                </div>

                <button
                  onClick={() => setIsTruckModalOpen(false)}
                  className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveTruck} className="space-y-4 text-xs">
                {/* Plate & Driver */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">
                      ژمارەی تابلۆی بارهەڵگر <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="نموونە: ایران 23 / 789 ب 12"
                      value={truckForm.plateNumber}
                      onChange={(e) => setTruckForm({ ...truckForm, plateNumber: e.target.value })}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                    />
                  </div>

                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">
                      ناوی شۆفێر <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="ناوی تەواوی شۆفێر"
                      value={truckForm.driverName}
                      onChange={(e) => setTruckForm({ ...truckForm, driverName: e.target.value })}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                    />
                  </div>
                </div>

                {/* Tons & Destination */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">
                      بڕی بار بە تۆن <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      placeholder="نموونە: 25.90 یان 26.584"
                      value={truckForm.tonsCarried}
                      onChange={(e) => {
                        const normalized = e.target.value
                          .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
                          .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
                          .replace(/,/g, '.');
                        if (/^\d*\.?\d*$/.test(normalized)) {
                          setTruckForm({ ...truckForm, tonsCarried: normalized });
                        }
                      }}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>

                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">
                      شوێنی گەیندن / مەبەست <span className="text-neutral-500 font-normal text-[11px]">(ئارەزوومەندانە)</span>
                    </label>
                    <input
                      type="text"
                      placeholder="نموونە: سلێمانی - کۆگای سەرەکی عەلوە"
                      value={truckForm.destination}
                      onChange={(e) => setTruckForm({ ...truckForm, destination: e.target.value })}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                    />
                  </div>
                </div>

                {/* Sent By (Auto-Remembering Combobox) & Dispatch Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div ref={senderComboboxRef} className="relative">
                    <label className="block text-neutral-300 font-semibold mb-1">
                      نێردراوە لەلایەن
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        autoComplete="off"
                        placeholder="ناوی نێرەر هەڵبژێرە یان بنووسە..."
                        value={truckForm.sentBy}
                        onFocus={() => setIsSenderDropdownOpen(true)}
                        onClick={() => setIsSenderDropdownOpen(true)}
                        onChange={(e) => {
                          setTruckForm({ ...truckForm, sentBy: e.target.value });
                          setIsSenderDropdownOpen(true);
                          setSenderHighlightIndex(-1);
                        }}
                        onKeyDown={(e) => {
                          if (!isSenderDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                            setIsSenderDropdownOpen(true);
                            return;
                          }
                          if (e.key === 'ArrowDown') {
                            e.preventDefault();
                            if (filteredTruckSenders.length > 0) {
                              setSenderHighlightIndex((prev) =>
                                prev < filteredTruckSenders.length - 1 ? prev + 1 : 0
                              );
                            }
                          } else if (e.key === 'ArrowUp') {
                            e.preventDefault();
                            if (filteredTruckSenders.length > 0) {
                              setSenderHighlightIndex((prev) =>
                                prev > 0 ? prev - 1 : filteredTruckSenders.length - 1
                              );
                            }
                          } else if (e.key === 'Enter' && isSenderDropdownOpen && senderHighlightIndex >= 0 && filteredTruckSenders[senderHighlightIndex]) {
                            e.preventDefault();
                            setTruckForm({ ...truckForm, sentBy: filteredTruckSenders[senderHighlightIndex] });
                            setIsSenderDropdownOpen(false);
                            setSenderHighlightIndex(-1);
                          } else if (e.key === 'Escape') {
                            setIsSenderDropdownOpen(false);
                            setSenderHighlightIndex(-1);
                          }
                        }}
                        className="w-full bg-[#050505] border border-white/10 rounded-xl pr-3 pl-8 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-emerald-500/50 transition-colors"
                      />
                      <button
                        type="button"
                        tabIndex={-1}
                        onClick={() => setIsSenderDropdownOpen((prev) => !prev)}
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                        aria-label="کردنەوەی لیستی نێرەرەکان"
                      >
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform duration-200 ${
                            isSenderDropdownOpen ? 'rotate-180 text-emerald-400' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {/* Floating Glassmorphic Auto-Remember Suggestion Dropdown */}
                    <AnimatePresence>
                      {isSenderDropdownOpen && (
                        <motion.div
                          initial={{ opacity: 0, y: -6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.15 }}
                          className="sender-combobox-dropdown absolute right-0 left-0 top-full mt-1.5 rounded-xl p-1.5 z-30 max-h-48 overflow-y-auto custom-combobox-scrollbar"
                        >
                          {filteredTruckSenders.length > 0 ? (
                            <div className="space-y-0.5">
                              {filteredTruckSenders.map((sender, idx) => {
                                const isSelected =
                                  normalizeSenderName(truckForm.sentBy).toLowerCase() === sender.toLowerCase();
                                const isHighlighted = idx === senderHighlightIndex;
                                return (
                                  <button
                                    key={sender}
                                    type="button"
                                    onMouseDown={(e) => {
                                      e.preventDefault();
                                      setTruckForm({ ...truckForm, sentBy: sender });
                                      setIsSenderDropdownOpen(false);
                                      setSenderHighlightIndex(-1);
                                    }}
                                    className={`sender-combobox-option w-full text-right px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer ${
                                      isSelected || isHighlighted
                                        ? 'is-active text-white font-semibold'
                                        : 'text-neutral-300'
                                    }`}
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <Send className="w-3 h-3 text-emerald-400/80 shrink-0" />
                                      <span className="truncate">{sender}</span>
                                    </span>
                                    {isSelected && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                                  </button>
                                );
                              })}
                            </div>
                          ) : !isNewSenderTyped ? (
                            <div className="px-2.5 py-2.5 text-[11px] text-neutral-400 text-center">
                              هیچ نێرەرێک تۆمار نەکراوە — ناوێک بنووسە بۆ پاشەکەوتکردنی خۆکار
                            </div>
                          ) : null}

                          {isNewSenderTyped && (
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                setTruckForm({
                                  ...truckForm,
                                  sentBy: normalizeSenderName(truckForm.sentBy),
                                });
                                setIsSenderDropdownOpen(false);
                                setSenderHighlightIndex(-1);
                              }}
                              className="w-full text-right mt-1 px-2.5 py-2 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-300 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span className="truncate">
                                زیادکردنی «{normalizeSenderName(truckForm.sentBy)}» (خۆکارانە پاشەکەوت دەبێت)
                              </span>
                            </button>
                          )}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">بەرواری بارکردن / دەرچوون</label>
                    <input
                      type="date"
                      value={truckForm.dispatchDate}
                      onChange={(e) => setTruckForm({ ...truckForm, dispatchDate: e.target.value })}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>
                </div>

                {/* Notes */}
                <div>
                  <label className="block text-neutral-300 font-semibold mb-1">تێبینی</label>
                  <textarea
                    rows={2}
                    placeholder="کوالیتی بار، دۆخی پشکنین، هتد..."
                    value={truckForm.notes}
                    onChange={(e) => setTruckForm({ ...truckForm, notes: e.target.value })}
                    className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setIsTruckModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 font-medium transition-colors cursor-pointer border border-white/[0.08]"
                  >
                    پەشیمانبوونەوە
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 font-bold transition-colors shadow-sm cursor-pointer"
                  >
                    {editingTruck ? 'پاشەکەوتکردنی گۆڕانکاری' : 'زیادکردنی بارهەڵگر'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ====================================================
          MODAL: ADD / EDIT EXPENSE
          ==================================================== */}
      <AnimatePresence>
        {isExpenseModalOpen && (
          <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsExpenseModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />

            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#0f1115] border border-white/10 rounded-2xl p-4 sm:p-6 shadow-2xl z-10 max-h-[92vh] overflow-y-auto my-2 sm:my-auto"
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08] mb-5">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-white/[0.05] text-white border border-white/10">
                    <Scale className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>{editingExpense ? 'دەستکاریکردنی مەسروف' : 'تۆمارکردنی خەرجی نوێ'}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded-full font-semibold bg-white/10 text-neutral-300 border border-white/15">
                        {expenseForm.region === 'iran' ? '🇮🇷 لقی ئێران' : '🇮🇶 لقی عێراق'}
                      </span>
                    </h3>
                    <p className="text-xs text-neutral-400">بۆ مامەڵەی: {safeTransaction.name}</p>
                  </div>
                </div>

                <button
                  onClick={() => setIsExpenseModalOpen(false)}
                  className="p-2 rounded-xl text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveExpense} className="space-y-4 text-xs">
                {/* Amount Inputs */}
                {expenseForm.region === 'iran' ? (
                  /* IRAN EXPENSE: Toman & Exchange Rate Calculator */
                  <div className="p-4 rounded-xl bg-[#050505] border border-white/10 space-y-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-base">🇮🇷</span>
                        <span className="font-bold text-white text-xs">
                          خەرجی بە دراوی تمەن و گۆڕینەوە بۆ دۆلار
                        </span>
                      </div>
                      <span className="text-[11px] text-neutral-400 font-numeric">
                        تمەن ÷ صەرف = $ دۆلار
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* 1. Toman Amount */}
                      <div>
                        <label className="block text-neutral-300 font-semibold mb-1 text-[11px]">
                          بڕی خەرجی بە تمەن <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="number"
                          placeholder="نموونە: 500000000"
                          value={expenseForm.amountLocal}
                          onChange={(e) => handleTomanCalculation(e.target.value, expenseForm.exchangeRate)}
                          className="w-full bg-[#0f1115] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                        />
                        {expenseForm.amountLocal && Number(expenseForm.amountLocal) > 0 && (
                          <div className="text-[10px] text-neutral-300 mt-1 font-numeric">
                            {formatNumber(Number(expenseForm.amountLocal))} تمەن
                          </div>
                        )}
                      </div>

                      {/* 2. Exchange Rate per $1 */}
                      <div>
                        <label className="block text-neutral-300 font-semibold mb-1 text-[11px]">
                          نرخی ١ دۆلار بە تمەن (صەرف) <span className="text-rose-400">*</span>
                        </label>
                        <input
                          type="number"
                          placeholder="نموونە: 265000"
                          value={expenseForm.exchangeRate}
                          onChange={(e) => handleTomanCalculation(expenseForm.amountLocal, e.target.value)}
                          className="w-full bg-[#0f1115] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                        />
                        {expenseForm.exchangeRate && Number(expenseForm.exchangeRate) > 0 && (
                          <div className="text-[10px] text-neutral-400 mt-1 font-numeric">
                            $1 = {formatNumber(Number(expenseForm.exchangeRate))} تمەن
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Result: Dollar USD */}
                    <div className="pt-2 border-t border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                      <div>
                        <label className="block text-white font-bold mb-0.5 text-xs">
                          کۆی خەرجی بە دۆلار ($ USD) <span className="text-rose-400">*</span>
                        </label>
                        <p className="text-[10px] text-neutral-400">
                          بە خۆکاری حیسابکراوە
                        </p>
                      </div>

                      <div className="flex items-center gap-2 w-full sm:w-auto">
                        {expenseForm.amountUSD && !Number.isInteger(Number(expenseForm.amountUSD)) && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpenseForm((prev) => ({
                                ...prev,
                                amountUSD: Math.round(Number(prev.amountUSD)).toString(),
                              }))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white border border-white/15 text-[11px] font-semibold cursor-pointer transition-colors"
                            title="گردکردنەوە بۆ ژمارەی تەواو"
                          >
                            گردکردنەوە: ${Math.round(Number(expenseForm.amountUSD))}
                          </button>
                        )}
                        <div className="relative flex-1 sm:w-36">
                          <input
                            type="number"
                            step="any"
                            required
                            placeholder="1887"
                            value={expenseForm.amountUSD}
                            onChange={(e) => setExpenseForm({ ...expenseForm, amountUSD: e.target.value })}
                            className="w-full bg-[#0f1115] border border-white/20 rounded-xl px-3 py-2 text-white font-bold font-numeric text-base focus:outline-none focus:border-white/40"
                          />
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 font-bold text-xs">$</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  /* IRAQ EXPENSE: Amount USD */
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">
                      بڕ بە دۆلار ($ USD) <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      placeholder="نموونە: 650"
                      value={expenseForm.amountUSD}
                      onChange={(e) => setExpenseForm({ ...expenseForm, amountUSD: e.target.value })}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>
                )}

                {/* Paid By & Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">دراوە لەلایەن کێ؟</label>
                    <select
                      value={expenseForm.paidBy}
                      onChange={(e) =>
                        setExpenseForm({
                          ...expenseForm,
                          paidBy: e.target.value as 'me' | 'partner' | 'shared',
                        })
                      }
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white focus:outline-none focus:border-white/30 cursor-pointer"
                    >
                      <option value="me">لەلایەن منەوە (من داومە)</option>
                      <option value="partner">لەلایەن شەریکەوە (هاوبەش داویەتی)</option>
                      <option value="shared">لەسەر حسابی هاوبەش دراوە</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-neutral-300 font-semibold mb-1">بەروار</label>
                    <input
                      type="date"
                      value={expenseForm.date}
                      onChange={(e) => setExpenseForm({ ...expenseForm, date: e.target.value })}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white font-numeric focus:outline-none focus:border-white/30"
                    />
                  </div>
                </div>

                {/* Sent To / Recipient (Auto-Remembering Combobox) */}
                <div ref={recipientComboboxRef} className="relative">
                  <label className="block text-neutral-300 font-semibold mb-1">
                    نێردراوە بۆ کێ؟
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      autoComplete="off"
                      placeholder="ناوی وەرگر هەڵبژێرە یان بنووسە..."
                      value={expenseForm.sentTo}
                      onFocus={() => setIsRecipientDropdownOpen(true)}
                      onClick={() => setIsRecipientDropdownOpen(true)}
                      onChange={(e) => {
                        setExpenseForm({ ...expenseForm, sentTo: e.target.value });
                        setIsRecipientDropdownOpen(true);
                        setRecipientHighlightIndex(-1);
                      }}
                      onKeyDown={(e) => {
                        if (!isRecipientDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                          setIsRecipientDropdownOpen(true);
                          return;
                        }
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          if (filteredExpenseRecipients.length > 0) {
                            setRecipientHighlightIndex((prev) =>
                              prev < filteredExpenseRecipients.length - 1 ? prev + 1 : 0
                            );
                          }
                        } else if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          if (filteredExpenseRecipients.length > 0) {
                            setRecipientHighlightIndex((prev) =>
                              prev > 0 ? prev - 1 : filteredExpenseRecipients.length - 1
                            );
                          }
                        } else if (
                          e.key === 'Enter' &&
                          isRecipientDropdownOpen &&
                          recipientHighlightIndex >= 0 &&
                          filteredExpenseRecipients[recipientHighlightIndex]
                        ) {
                          e.preventDefault();
                          setExpenseForm({
                            ...expenseForm,
                            sentTo: filteredExpenseRecipients[recipientHighlightIndex],
                          });
                          setIsRecipientDropdownOpen(false);
                          setRecipientHighlightIndex(-1);
                        } else if (e.key === 'Escape') {
                          setIsRecipientDropdownOpen(false);
                          setRecipientHighlightIndex(-1);
                        }
                      }}
                      className="w-full bg-[#050505] border border-white/10 rounded-xl pr-3 pl-8 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-cyan-500/50 transition-colors"
                    />
                    <button
                      type="button"
                      tabIndex={-1}
                      onClick={() => setIsRecipientDropdownOpen((prev) => !prev)}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-white transition-colors cursor-pointer"
                      aria-label="کردنەوەی لیستی وەرگرەکان"
                    >
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          isRecipientDropdownOpen ? 'rotate-180 text-cyan-400' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {/* Floating Glassmorphic Auto-Remember Recipient Dropdown */}
                  <AnimatePresence>
                    {isRecipientDropdownOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.15 }}
                        className="sender-combobox-dropdown absolute right-0 left-0 top-full mt-1.5 rounded-xl p-1.5 z-30 max-h-48 overflow-y-auto custom-combobox-scrollbar"
                      >
                        {filteredExpenseRecipients.length > 0 ? (
                          <div className="space-y-0.5">
                            {filteredExpenseRecipients.map((recipient, idx) => {
                              const isSelected =
                                normalizeSenderName(expenseForm.sentTo).toLowerCase() ===
                                recipient.toLowerCase();
                              const isHighlighted = idx === recipientHighlightIndex;
                              return (
                                <button
                                  key={recipient}
                                  type="button"
                                  onMouseDown={(e) => {
                                    e.preventDefault();
                                    setExpenseForm({ ...expenseForm, sentTo: recipient });
                                    setIsRecipientDropdownOpen(false);
                                    setRecipientHighlightIndex(-1);
                                  }}
                                  className={`sender-combobox-option w-full text-right px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 cursor-pointer ${
                                    isSelected || isHighlighted
                                      ? 'is-active text-white font-semibold'
                                      : 'text-neutral-300'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <UserCheck className="w-3 h-3 text-cyan-400/85 shrink-0" />
                                    <span className="truncate">{recipient}</span>
                                  </span>
                                  {isSelected && <Check className="w-3.5 h-3.5 text-cyan-400 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        ) : !isNewRecipientTyped ? (
                          <div className="px-2.5 py-2.5 text-[11px] text-neutral-400 text-center">
                            هیچ وەرگرێک تۆمار نەکراوە — ناوێک بنووسە بۆ پاشەکەوتکردنی خۆکار
                          </div>
                        ) : null}

                        {isNewRecipientTyped && (
                          <button
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setExpenseForm({
                                ...expenseForm,
                                sentTo: normalizeSenderName(expenseForm.sentTo),
                              });
                              setIsRecipientDropdownOpen(false);
                              setRecipientHighlightIndex(-1);
                            }}
                            className="w-full text-right mt-1 px-2.5 py-2 rounded-lg bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/25 text-cyan-300 text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                            <span className="truncate">
                              زیادکردنی «{normalizeSenderName(expenseForm.sentTo)}» (خۆکارانە پاشەکەوت دەبێت)
                            </span>
                          </button>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Notes */}
                <div>
                  <label className="block text-neutral-300 font-semibold mb-1">تێبینی یان ژمارەی وەسڵ</label>
                  <textarea
                    rows={2}
                    placeholder="ژمارەی پسوولەی فەرمی..."
                    value={expenseForm.notes}
                    onChange={(e) => setExpenseForm({ ...expenseForm, notes: e.target.value })}
                    className="w-full bg-[#050505] border border-white/10 rounded-xl px-3 py-2 text-white placeholder-neutral-500 focus:outline-none focus:border-white/30"
                  />
                </div>

                <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setIsExpenseModalOpen(false)}
                    className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 font-medium transition-colors cursor-pointer border border-white/[0.08]"
                  >
                    پەشیمانبوونەوە
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 font-bold transition-colors shadow-sm cursor-pointer"
                  >
                    {editingExpense ? 'پاشەکەوتکردن' : 'تۆمارکردنی خەرجی'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ====================================================
          CONFIRM DELETE TRANSACTION MODAL
          ==================================================== */}
      <AnimatePresence>
        {transactionToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setTransactionToDelete(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-sm bg-[#0f1115] border border-white/10 rounded-2xl p-5 shadow-2xl z-10 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-400 mx-auto flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-bold text-white">سڕینەوەی ئەم مامەڵەیە؟</h4>
                <p className="text-xs text-neutral-400 mt-1">
                  ئایا دڵنیایت لە سڕینەوەی مامەڵەی <strong className="text-white">{transactionToDelete.name}</strong>؟ سەرجەم بارهەڵگرەکان و خەرجییەکانی ئەم وەجبەیە دەسڕدرێنەوە.
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  disabled={isDeletingTransaction}
                  onClick={() => setTransactionToDelete(null)}
                  className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 text-xs font-semibold border border-white/[0.08] cursor-pointer disabled:opacity-50"
                >
                  نەخێر، پەشیمانم
                </button>
                <button
                  type="button"
                  disabled={isDeletingTransaction}
                  onClick={() => handleDeleteTransaction(transactionToDelete.id)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-bold shadow-md cursor-pointer flex items-center justify-center gap-1.5 min-w-[110px]"
                >
                  {isDeletingTransaction ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>دەسڕدرێتەوە...</span>
                    </>
                  ) : (
                    <span>بەڵێ، بیسڕەوە</span>
                  )}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Truck Confirm */}
      <AnimatePresence>
        {truckToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setTruckToDelete(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-sm bg-[#0f1115] border border-white/10 rounded-2xl p-5 shadow-2xl z-10 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-400 mx-auto flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-bold text-white">سڕینەوەی بارهەڵگر؟</h4>
                <p className="text-xs text-neutral-400 mt-1">
                  ئایا دڵنیایت لە سڕینەوەی بارهەڵگری <strong className="text-white">{truckToDelete.plateNumber}</strong> بە بڕی {truckToDelete.tonsRaw && truckToDelete.tonsRaw.trim() !== '' ? truckToDelete.tonsRaw.trim() : truckToDelete.tonsCarried} تۆن؟
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  onClick={() => setTruckToDelete(null)}
                  className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 text-xs font-semibold border border-white/[0.08]"
                >
                  نەخێر
                </button>
                <button
                  onClick={() => handleDeleteTruck(truckToDelete.id)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md"
                >
                  بەڵێ، بیسڕەوە
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Expense Confirm */}
      <AnimatePresence>
        {expenseToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setExpenseToDelete(null)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.98, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.98, opacity: 0 }}
              className="relative w-full max-w-sm bg-[#0f1115] border border-white/10 rounded-2xl p-5 shadow-2xl z-10 text-center space-y-4"
            >
              <div className="w-12 h-12 rounded-full bg-rose-500/10 text-rose-400 mx-auto flex items-center justify-center">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-base font-bold text-white">سڕینەوەی مەسروف؟</h4>
                <p className="text-xs text-neutral-400 mt-1">
                  ئایا دڵنیایت لە سڕینەوەی خەرجی <strong className="text-white">{expenseToDelete.notes || expenseToDelete.title || (expenseToDelete.region === 'iran' ? 'خەرجی لقی ئێران' : 'خەرجی لقی عێراق')}</strong> بە بڕی {formatUSD(expenseToDelete.amountUSD)}؟
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  onClick={() => setExpenseToDelete(null)}
                  className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-neutral-300 text-xs font-semibold border border-white/[0.08]"
                >
                  نەخێر
                </button>
                <button
                  onClick={() => handleDeleteExpense(expenseToDelete.id)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md"
                >
                  بەڵێ، بیسڕەوە
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* ====================================================
          DATABASE CONNECTIVITY & CLOUD DIAGNOSTICS MODAL
          ==================================================== */}
      <AnimatePresence>
        {isDbModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsDbModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="relative w-full max-w-lg bg-[#0f1115] border border-white/10 rounded-2xl p-6 shadow-2xl z-10 space-y-5"
            >
              {/* Header */}
              <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 rounded-xl bg-white/[0.05] border border-white/10 text-white">
                    <Database className="w-5 h-5 text-emerald-400" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">پشکنینی پەیوەندی داتابەیس</h3>
                    <p className="text-xs text-neutral-400 mt-0.5">
                      دۆخی پەیوەندی ڕاستەوخۆ لەگەڵ Google Cloud Firestore
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsDbModalOpen(false)}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Live Status Card */}
              <div
                className={`p-4 rounded-xl border flex items-center justify-between ${
                  dbStatus === 'connected'
                    ? 'bg-emerald-500/10 border-emerald-500/20 text-emerald-300'
                    : dbStatus === 'syncing'
                    ? 'bg-blue-500/10 border-blue-500/20 text-blue-300'
                    : dbStatus === 'from_cache'
                    ? 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                    : 'bg-rose-500/10 border-rose-500/20 text-rose-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="relative flex h-3 w-3 shrink-0">
                    {dbStatus === 'connected' && (
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    )}
                    <span
                      className={`relative inline-flex rounded-full h-3 w-3 ${
                        dbStatus === 'connected'
                          ? 'bg-emerald-500'
                          : dbStatus === 'syncing'
                          ? 'bg-blue-500 animate-pulse'
                          : dbStatus === 'from_cache'
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                      }`}
                    />
                  </span>
                  <div>
                    <h4 className="text-sm font-bold">
                      {dbStatus === 'connected'
                        ? 'پەیوەندی بەستراوە و چالاکە (Connected)'
                        : dbStatus === 'syncing'
                        ? 'لە دۆخی هاوکاتکردندایە... (Syncing)'
                        : dbStatus === 'from_cache'
                        ? 'خوێندنەوە لە کاشی ناوخۆیی (Offline Cache)'
                        : 'پەیوەندی نەبەستراوە (Offline / Error)'}
                    </h4>
                    <p className="text-xs opacity-80 mt-0.5">
                      {dbStatus === 'connected'
                        ? 'سەرجەم تۆمارەکان بە ڕاستەوخۆیی لە هەورەوە دەخوێندرێنەوە و هاوکات دەکرێن.'
                        : dbStatus === 'from_cache'
                        ? 'دەستڕاگەیشتن بە ئینتەرنێت هێواشە یان کاشی ئامێر بەکاردەهێنرێت.'
                        : 'تکایە هێڵی ئینتەرنێت بپشکنە یان دوگمەی پشکنین دابگرە.'}
                    </p>
                  </div>
                </div>
                {dbLatency !== null && dbStatus === 'connected' && (
                  <div className="text-left font-mono text-xs font-bold px-2.5 py-1 rounded bg-black/40 border border-emerald-500/30 shrink-0">
                    {dbLatency} ms
                  </div>
                )}
              </div>

              {/* Database Technical Details Grid */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="p-3 rounded-xl bg-[#050505] border border-white/[0.06]">
                  <span className="text-[11px] text-neutral-400 block mb-0.5">پڕۆژەی فایەربەیس (Project ID)</span>
                  <span className="font-mono text-white font-medium">mystore-51968</span>
                </div>

                <div className="p-3 rounded-xl bg-[#050505] border border-white/[0.06]">
                  <span className="text-[11px] text-neutral-400 block mb-0.5">داتابەیس (Database ID)</span>
                  <span className="font-mono text-white font-medium">default</span>
                </div>

                <div className="p-3 rounded-xl bg-[#050505] border border-white/[0.06]">
                  <span className="text-[11px] text-neutral-400 block mb-0.5">کۆڵێکشن (Firestore Collection)</span>
                  <span className="font-mono text-white font-medium">transactions</span>
                </div>

                <div className="p-3 rounded-xl bg-[#050505] border border-white/[0.06]">
                  <span className="text-[11px] text-neutral-400 block mb-0.5">مامەڵەکان لە داتابەیس</span>
                  <span className="text-white font-bold">{store.transactions.length} مامەڵە</span>
                </div>
              </div>

              {lastSyncedTime && (
                <div className="flex items-center justify-between text-xs text-neutral-400 px-1">
                  <span>دواین کاتی هاوکاتکردنی سەركەوتوو:</span>
                  <span className="text-white font-mono">{lastSyncedTime}</span>
                </div>
              )}

              {dbErrorMessage && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs">
                  <span className="font-bold">هەڵەی تۆمارکراو: </span>
                  {dbErrorMessage}
                </div>
              )}

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col sm:flex-row items-center gap-2">
                <button
                  type="button"
                  disabled={isTestingDb}
                  onClick={handleTestConnection}
                  className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-white text-black hover:bg-neutral-200 font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 select-none"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isTestingDb ? 'animate-spin' : ''}`} />
                  <span>{isTestingDb ? 'پشکنین لە جێبەجێکردندایە...' : 'پشکنینی پەیوەندی ئێستا'}</span>
                </button>

                <button
                  type="button"
                  disabled={isTestingDb || isCloudSyncing}
                  onClick={handleForceCloudSync}
                  className="w-full sm:w-auto py-2.5 px-4 rounded-xl bg-white/[0.05] hover:bg-white/10 text-white font-semibold text-xs border border-white/10 flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50 select-none"
                  title="ناردن و هاوکاتکردنەوەی تەواوی داتاکان بۆ هەور"
                >
                  <Cloud className="w-3.5 h-3.5 text-blue-400" />
                  <span>هاوکاتکردنی دەستی</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ====================================================
          EXCEL EXPORT OPTIONS MODAL
          ==================================================== */}
      <AnimatePresence>
        {isExportOptionsModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsExportOptionsModalOpen(false)}
              className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              className="relative w-full max-w-md bg-[#0f1115] border border-white/10 rounded-2xl p-6 shadow-2xl z-10 space-y-5"
            >
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">داگرتنی فایلی ئێکسڵ (.xlsx)</h3>
                    <p className="text-xs text-neutral-400 mt-0.5">شێوازی داگرتنی زانیارییەکان دیاری بکە</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsExportOptionsModalOpen(false)}
                  className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3">
                {/* 1. All Transactions */}
                <button
                  type="button"
                  onClick={() => {
                    setIsExportOptionsModalOpen(false);
                    exportPopcornToExcel(store.transactions);
                    playSound('success');
                  }}
                  className="w-full text-right p-4 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.08] hover:border-emerald-500/40 transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-sm text-white group-hover:text-emerald-300 transition-colors">
                      📊 داگرتنی سەرجەم مامەڵەکان ({store.transactions.length} مامەڵە)
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      پێشنیارکراو
                    </span>
                  </div>
                  <p className="text-xs text-neutral-400 leading-relaxed">
                    فایلی تەواوی ئێکسڵ لەخۆگری پەڕەی پوختەی بەراوردکاری سەرجەم مامەڵەکان ({store.transactions.map((t) => t.name).join('، ')}) و شیتە جیاوازەکانیان.
                  </p>
                </button>

                {/* 2. Current Transaction Only */}
                <button
                  type="button"
                  onClick={() => {
                    setIsExportOptionsModalOpen(false);
                    exportPopcornToExcel(safeTransaction, { singleOnly: true });
                    playSound('success');
                  }}
                  className="w-full text-right p-4 rounded-xl bg-white/[0.02] hover:bg-white/[0.06] border border-white/[0.06] hover:border-white/20 transition-all cursor-pointer group"
                >
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-sm text-neutral-200 group-hover:text-white transition-colors">
                      📄 تەنها ئەم مامەڵەیە («{safeTransaction.name}»)
                    </span>
                    <span className="text-[10px] text-neutral-400">
                      {safeTransaction.config.totalTons} تۆن
                    </span>
                  </div>
                  <p className="text-xs text-neutral-400 leading-relaxed">
                    تەنها زانیاری دارایی، بارهەڵگرەکان و خەرجییەکانی تایبەت بەم مامەڵەیە دەردەهێنرێت.
                  </p>
                </button>

                {/* 3. Trucks and Expenses Quick Links */}
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsExportOptionsModalOpen(false);
                      exportTrucksToExcel(trucks, safeTransaction.name);
                      playSound('success');
                    }}
                    className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-neutral-300 hover:text-white text-xs font-semibold border border-white/10 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Truck className="w-3.5 h-3.5 text-amber-400" />
                    <span>تەنها بارهەڵگرەکان ({trucks.length})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsExportOptionsModalOpen(false);
                      exportExpensesToExcel(expenses, safeTransaction.name);
                      playSound('success');
                    }}
                    className="p-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-neutral-300 hover:text-white text-xs font-semibold border border-white/10 flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                    <span>تەنها خەرجییەکان ({expenses.length})</span>
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ====================================================
          REAL-TIME TOAST NOTIFICATION
          ==================================================== */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.95 }}
            className={`fixed top-5 left-1/2 -translate-x-1/2 z-[100] px-4 py-3 rounded-2xl shadow-2xl border backdrop-blur-md flex items-center gap-3 text-xs sm:text-sm font-semibold max-w-md w-[90%] sm:w-auto ${
              toast.type === 'error'
                ? 'bg-rose-950/90 border-rose-500/40 text-rose-200 shadow-rose-950/50'
                : toast.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-200 shadow-emerald-950/50'
                : toast.type === 'warning'
                ? 'bg-amber-950/90 border-amber-500/40 text-amber-200 shadow-amber-950/50'
                : 'bg-neutral-900/90 border-white/20 text-neutral-200'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : toast.type === 'warning' ? (
              <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <Cloud className="w-4 h-4 text-blue-400 shrink-0" />
            )}
            <span className="flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-1 rounded-lg hover:bg-white/10 text-neutral-400 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {/* ====================================================
          DEALS-ONLY AI FINANCIAL ASSISTANT (مامەڵە کردنی کاڵا ONLY)
          ==================================================== */}
      <AIChatWidget
        transactions={store.transactions}
        activeDealName={selectedTransactionId ? safeTransaction.name : null}
      />
    </div>
  );
};
