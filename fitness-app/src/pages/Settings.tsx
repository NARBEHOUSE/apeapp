import { useState, useRef, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Key,
  User,
  Database,
  Users,
  Info,
  Check,
  X,
  Download,
  Upload,
  Trash2,
  LogOut,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  Calculator,
  TrendingUp,
  RefreshCw,
  LayoutDashboard,
  FileText,
  Loader2 as Loader2Icon,
  Palette,
  Cloud,
  CloudOff,
  UserPlus,
  UserX,
  RotateCcw,
  History,
  FolderOpen,
} from 'lucide-react';
import type { Profile, BodyStats, FitnessGoal, ActivityLevel, Gender, MacroTargetHistoryEntry } from '../types';
import { useGoogleAuth, type SyncBinItem } from '../contexts/GoogleAuthContext';
import { useLocalBackup } from '../contexts/useLocalBackup';
import { hasCoachScope, requestCoachAccess } from '../utils/googleAuth';
import { nextReconnectAt } from '../utils/syncSchedule';
import { useCoach } from '../hooks/useCoach';
import { ClientView } from '../components/coach/ClientView';
import { CoachHistory as CoachHistoryComponent } from '../components/coach/CoachHistory';
// USDA now uses Cloudflare Worker proxy — no user key needed
import { testClaudeKey } from '../utils/claudeVision';
import { saveApiKey, deleteApiKey, getApiKey, detectProvider, getLastSessionError } from '../utils/apiKeyManager';
import {
  exportAllData, downloadJSON, importData, clearAllData,
  exportAllPrograms, importProgramsBundle,
  exportCustomFoods, importCustomFoods,
} from '../utils/exportImport';
import { importCSV, importMacroFactorXLSX, getSourceLabel, type ImportResult, type ImportSource } from '../utils/csvImport';
import { getDB } from '../db';
import { getDashboardConfig, saveDashboardConfig, type DashboardCardConfig } from '../utils/dashboardConfig';
import { getActiveThemeId, setActiveTheme, THEMES, type ThemeId } from '../utils/themes';
import { getActiveFontSize, setActiveFontSize, type FontSize } from '../utils/fontSize';
import { markBackupDone, getLastBackupDate } from '../utils/backupReminder';
import { generateReport, generateCSV, generateHTMLReport, generatePDFReport, downloadFile } from '../utils/reportGenerator';
import {
  calculateMacros,
  calculateTDEE,
  calculateAutoAdjustment,
  rescaleMacrosToCalories,
  computeBaselineWeightLbs,
  checkBaselineRecovery,
  BASELINE_RECOVERY_TOLERANCE_LBS,
  heightToCm,
  cmToFeetInches,
  lbsToKg,
  kgToLbs,
  ACTIVITY_LABELS,
  GOAL_LABELS,
  GOAL_DESCRIPTIONS,
  type AutoAdjustResult,
} from '../utils/tdee';
import { getMeasurementsByProfile, deleteMeasurement } from '../db/progress';
import { getAllPrograms } from '../db/programs';
import { deleteWorkoutSession, getSessionsByProfile } from '../db/workouts';
import { deleteFoodEntry, getFoodEntriesByProfile } from '../db/nutrition';
import { deleteStepEntry, getStepsByProfile } from '../db/steps';
import { Modal } from '../components/shared/Modal';
import { ImageCropper } from '../components/shared/ImageCropper';
import { toast } from '../components/shared/Toast';
import { formatDate, formatShortDate, daysAgo, today as todayISO } from '../utils/dateHelpers';
import { ConfirmDialog } from '../components/shared/ConfirmDialog';
import type { SyncSnapshot } from '../utils/googleDrive';
import { getMacroTargetsForDate, getTargetEffectiveDate } from '../utils/macroTargetHistory';

interface Props {
  profile: Profile;
  onUpdateProfile: (id: string, updates: Partial<Profile>, options?: { macroTargetEffectiveDate?: string }) => void;
  onSetMacroTargetHistory: (id: string, history: MacroTargetHistoryEntry[]) => void;
  profiles: Profile[];
  onDeleteProfile: (id: string) => void;
  onLogout: () => void;
}

type Section = 'google' | 'coach' | 'theme' | 'api' | 'dashboard' | 'reports' | 'profile' | 'tdee' | 'data' | 'profiles' | 'about';

const REST_OPTIONS = [0, 60, 90, 120];

export function Settings({ profile, onUpdateProfile, onSetMacroTargetHistory, profiles, onLogout }: Props) {
  const { user: googleUser, isSignedIn: googleSignedIn, signIn: googleSignIn, signOut: googleSignOut, deleteCloudDataAndSignOut, syncStatus, lastSynced, syncNow, listSnapshots, restoreSnapshot, listSyncBin, restoreFromSyncBin, isLoading: googleLoading, keyLoaded, keyLoadError, reconnectApiKey } = useGoogleAuth();
  const [snapshots, setSnapshots] = useState<SyncSnapshot[] | null>(null);
  const [binItems, setBinItems] = useState<SyncBinItem[] | null>(null);
  const [binRestoring, setBinRestoring] = useState<string | null>(null);
  const [snapshotsLoading, setSnapshotsLoading] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<SyncSnapshot | null>(null);
  const localBackup = useLocalBackup();
  const {
    myCoachRels, myClients, loading: coachLoading, pendingChanges,
    revokeCoachAccess, syncCoachFiles,
    addClient, removeClient, discoverClients, getClientData, pushChangesToClient,
    checkForClientResponse, acknowledgeClientResponse, backupClientData, getLog,
    pendingInvites, blockList,
    checkPendingInvites, inviteClient, acceptInvite, declineInvite, blockAndDeclineInvite, unblockCoach,
  } = useCoach();

  const [viewingClient, setViewingClient] = useState<{ fileId: string; data: Record<string, unknown> } | null>(null);
  const [showCoachHistory, setShowCoachHistory] = useState(false);
  const [inviteClientEmail, setInviteClientEmail] = useState('');
  const [invitePermissions, setInvitePermissions] = useState<Record<string, 'full' | 'readonly'>>({});
  const [acceptingInviteId, setAcceptingInviteId] = useState<string | null>(null);
  const [sendingInvite, setSendingInvite] = useState(false);

  // Expanded sections — auto-expand if navigated with state
  const location = useLocation();
  const [expanded, setExpanded] = useState<Set<Section>>(() => {
    const navSection = (location.state as { section?: Section })?.section;
    return new Set(navSection ? [navSection] : ['api']);
  });

  // Check for pending coach invites when coach section opens
  useEffect(() => {
    if (expanded.has('coach') && googleUser?.email) {
      checkPendingInvites(googleUser.email);
    }
  }, [expanded, googleUser?.email]);

  // API Keys
  const [claudeKey, setClaudeKey] = useState(() => getApiKey());
  const claudeEnabled = !!claudeKey.trim();

  // Once the key has loaded on page load, populate the key field if it was empty.
  const [sessionDiagError, setSessionDiagError] = useState<string | null>(null);
  useEffect(() => {
    if (keyLoaded) {
      setClaudeKey((prev) => prev || getApiKey());
      setSessionDiagError(getLastSessionError());
    }
  }, [keyLoaded]);
  const [showClaudeKey, setShowClaudeKey] = useState(false);
  const [claudeStatus, setClaudeStatus] = useState<'idle' | 'testing' | 'valid' | 'invalid'>('idle');

  // Profile editing
  const [editName, setEditName] = useState(profile.name);
  const [editGoal] = useState(profile.goal);
  const [editUnits, setEditUnits] = useState(profile.units);
  const [editMeasurementUnit, setEditMeasurementUnit] = useState(profile.measurementUnit);
  const [editRestTimer, setEditRestTimer] = useState(profile.restTimerDuration);
  const [customRest, setCustomRest] = useState('');
  const [showCustomRest, setShowCustomRest] = useState(!REST_OPTIONS.includes(profile.restTimerDuration));
  const [editCalories, setEditCalories] = useState(String(profile.macroTargets.calories));
  const [editProtein, setEditProtein] = useState(String(profile.macroTargets.protein));
  const [editCarbs, setEditCarbs] = useState(String(profile.macroTargets.carbs));
  const [editFat, setEditFat] = useState(String(profile.macroTargets.fat));
  // When a macro-target edit actually took effect — defaults to today, but can be
  // backdated (e.g. "I actually switched 3 weeks ago") so history stays accurate.
  const [editEffectiveDate, setEditEffectiveDate] = useState(() => new Date().toISOString().split('T')[0]);

  // Goal History editor — direct add/edit/delete of tracked calorie/macro phases
  const [editingHistoryEntry, setEditingHistoryEntry] = useState<MacroTargetHistoryEntry | 'new' | null>(null);
  const [historyFormDate, setHistoryFormDate] = useState('');
  const [historyFormCalories, setHistoryFormCalories] = useState('');
  const [historyFormProtein, setHistoryFormProtein] = useState('');
  const [historyFormCarbs, setHistoryFormCarbs] = useState('');
  const [historyFormFat, setHistoryFormFat] = useState('');
  const [historyFormGoal, setHistoryFormGoal] = useState<FitnessGoal | ''>('');

  const recalcHistoryCaloriesFromMacros = (protein: string, carbs: string, fat: string) => {
    const cal = Math.round((parseFloat(protein) || 0) * 4 + (parseFloat(carbs) || 0) * 4 + (parseFloat(fat) || 0) * 9);
    setHistoryFormCalories(String(cal));
  };

  function openEditHistoryEntry(entry: MacroTargetHistoryEntry) {
    setEditingHistoryEntry(entry);
    setHistoryFormDate(entry.date);
    setHistoryFormCalories(String(entry.macroTargets.calories));
    setHistoryFormProtein(String(entry.macroTargets.protein));
    setHistoryFormCarbs(String(entry.macroTargets.carbs));
    setHistoryFormFat(String(entry.macroTargets.fat));
    setHistoryFormGoal(entry.fitnessGoal || '');
  }

  function openAddHistoryEntry() {
    setEditingHistoryEntry('new');
    setHistoryFormDate(new Date().toISOString().split('T')[0]);
    setHistoryFormCalories(String(profile.macroTargets.calories));
    setHistoryFormProtein(String(profile.macroTargets.protein));
    setHistoryFormCarbs(String(profile.macroTargets.carbs));
    setHistoryFormFat(String(profile.macroTargets.fat));
    setHistoryFormGoal(profile.bodyStats?.fitnessGoal || '');
  }

  function saveHistoryEntry() {
    if (!historyFormDate) return;
    const newEntry: MacroTargetHistoryEntry = {
      date: historyFormDate,
      macroTargets: {
        calories: parseInt(historyFormCalories) || 0,
        protein: parseInt(historyFormProtein) || 0,
        carbs: parseInt(historyFormCarbs) || 0,
        fat: parseInt(historyFormFat) || 0,
      },
      fitnessGoal: historyFormGoal || undefined,
    };
    const existing = profile.macroTargetHistory || [];
    const withoutOldDate = editingHistoryEntry && editingHistoryEntry !== 'new'
      ? existing.filter((h) => h.date !== editingHistoryEntry.date)
      : existing;
    const withoutNewDate = withoutOldDate.filter((h) => h.date !== newEntry.date);
    onSetMacroTargetHistory(profile.id, [...withoutNewDate, newEntry]);
    setEditingHistoryEntry(null);
    toast('Goal history updated', 'success');
  }

  function deleteHistoryEntry(date: string) {
    const existing = profile.macroTargetHistory || [];
    if (existing.length <= 1) {
      toast('You need at least one goal period', 'error');
      return;
    }
    onSetMacroTargetHistory(profile.id, existing.filter((h) => h.date !== date));
    setEditingHistoryEntry(null);
    toast('Goal period removed', 'success');
  }

  const sortedHistory = [...(profile.macroTargetHistory || [])].sort((a, b) => a.date.localeCompare(b.date));

  // Keep macro edit state in sync when profile changes externally (e.g. from Nutrition page)
  useEffect(() => {
    setEditCalories(String(profile.macroTargets.calories));
    setEditProtein(String(profile.macroTargets.protein));
    setEditCarbs(String(profile.macroTargets.carbs));
    setEditFat(String(profile.macroTargets.fat));
  }, [profile.macroTargets.calories, profile.macroTargets.protein, profile.macroTargets.carbs, profile.macroTargets.fat]);

  // Body stats editing
  const existingStats = profile.bodyStats;
  const existingHeight = existingStats ? cmToFeetInches(existingStats.heightCm) : { feet: 0, inches: 0 };
  const [editGender, setEditGender] = useState<Gender>(existingStats?.gender || 'male');
  const [editBirthday, setEditBirthday] = useState(profile.birthday || '');
  const editAge = editBirthday ? Math.floor((Date.now() - new Date(editBirthday + 'T00:00:00').getTime()) / (365.25 * 86400000)) : (existingStats?.age || 0);
  const [editFeet, setEditFeet] = useState(String(existingHeight.feet || ''));
  const [editInches, setEditInches] = useState(String(existingHeight.inches || ''));
  const [editWeight, setEditWeight] = useState(() => {
    let lbs: number | null = null;
    if (profile.lastKnownWeight) lbs = profile.lastKnownWeight;
    else if (existingStats?.weightKg) lbs = kgToLbs(existingStats.weightKg);
    if (lbs == null) return '';
    if (profile.units === 'metric') return String(Math.round(lbs * 0.453592 * 10) / 10);
    return String(Math.round(lbs));
  });
  const [editBodyFatPercent, setEditBodyFatPercent] = useState(
    existingStats?.bodyFatPercent != null ? String(existingStats.bodyFatPercent) : ''
  );
  const [editActivityLevel, setEditActivityLevel] = useState<ActivityLevel>(
    existingStats?.activityLevel || 'moderate'
  );
  const [editFitnessGoal, setEditFitnessGoal] = useState<FitnessGoal>(
    existingStats?.fitnessGoal || 'maintain'
  );
  const [editFiberTarget, setEditFiberTarget] = useState(String(profile.fiberTarget ?? 30));
  const [editStepGoal, setEditStepGoal] = useState(String(profile.stepGoal ?? 10000));

  // Auto-adjustment
  const [autoAdjustResult, setAutoAdjustResult] = useState<AutoAdjustResult | null>(null);
  const [adjustLoading, setAdjustLoading] = useState(false);
  // Most recent logged weigh-in, normalized to lbs — used to tell whether an active
  // temporary correction has walked weight back to the plan's trajectory yet.
  const [latestWeightLbs, setLatestWeightLbs] = useState<number | null>(null);

  const checkAutoAdjust = async () => {
    if (!profile.bodyStats) return;
    setAdjustLoading(true);
    try {
      const [measurements, allFood] = await Promise.all([
        getMeasurementsByProfile(profile.id),
        getFoodEntriesByProfile(profile.id),
      ]);
      const weightEntries = measurements
        .filter((m) => m.weight != null)
        .map((m) => ({
          date: m.date,
          weight: m.weight!,
          unit: m.weightUnit,
        }));
      const latestWeighIn = [...weightEntries].sort((a, b) => b.date.localeCompare(a.date))[0];
      setLatestWeightLbs(latestWeighIn ? (latestWeighIn.unit === 'kg' ? kgToLbs(latestWeighIn.weight) : latestWeighIn.weight) : null);
      const trackedCalories = allFood.map((e) => ({
        date: e.date,
        calories: e.calories * e.servingsConsumed,
      }));
      const result = calculateAutoAdjustment(
        weightEntries,
        profile.macroTargets.calories,
        profile.bodyStats.fitnessGoal,
        trackedCalories,
        {
          prescribedFor: (date) => getMacroTargetsForDate(profile, date).calories,
          targetChangedOn: getTargetEffectiveDate(profile, todayISO()),
        }
      );
      setAutoAdjustResult(result);

      // Backfill a baseline weight for a correction that was already active before
      // baseline-recovery tracking existed, so it starts picking up "back on track" the
      // same way a newly-started correction does, instead of never checking.
      const activeOverride = profile.temporaryCalorieOverride;
      if (activeOverride && activeOverride.baselineWeightLbs == null && latestWeighIn) {
        const latestLbs = latestWeighIn.unit === 'kg' ? kgToLbs(latestWeighIn.weight) : latestWeighIn.weight;
        onUpdateProfile(profile.id, {
          temporaryCalorieOverride: { ...activeOverride, baselineWeightLbs: computeBaselineWeightLbs(latestLbs, result) },
        });
      }
    } catch (e) {
      console.error('Auto-adjust check failed:', e);
    }
    setAdjustLoading(false);
  };

  useEffect(() => {
    checkAutoAdjust();
  }, [profile.id]);

  const applyAutoAdjust = () => {
    if (!autoAdjustResult?.shouldAdjust) return;
    // Rescale the existing macro targets to the new calorie total (protein grams held
    // constant, carbs/fat proportionally scaled) instead of recomputing macros from body
    // stats — that recompute path ignored the profile's actual current macros entirely.
    const adjustedMacros = rescaleMacrosToCalories(profile.macroTargets, autoAdjustResult.newCalories);

    const adjustment = {
      date: new Date().toISOString().split('T')[0],
      previousCalories: profile.macroTargets.calories,
      newCalories: autoAdjustResult.newCalories,
      reason: autoAdjustResult.reason,
      avgWeeklyChange: autoAdjustResult.avgWeeklyChange,
      kind: 'goal-change' as const,
    };

    onUpdateProfile(profile.id, {
      macroTargets: adjustedMacros,
      lastAutoAdjustDate: new Date().toISOString().split('T')[0],
      calorieAdjustments: [...(profile.calorieAdjustments || []), adjustment],
    });

    setEditCalories(String(adjustedMacros.calories));
    setEditProtein(String(adjustedMacros.protein));
    setEditCarbs(String(adjustedMacros.carbs));
    setEditFat(String(adjustedMacros.fat));
    toast(`Calories adjusted to ${adjustedMacros.calories}`, 'success');
    setAutoAdjustResult({ ...autoAdjustResult, shouldAdjust: false });
  };

  const startCorrection = () => {
    if (!autoAdjustResult?.correctionSuggestion) return;
    const cs = autoAdjustResult.correctionSuggestion;
    const correctedMacros = rescaleMacrosToCalories(profile.macroTargets, cs.calories);
    const startDate = new Date().toISOString().split('T')[0];

    onUpdateProfile(profile.id, {
      macroTargets: correctedMacros,
      temporaryCalorieOverride: {
        days: cs.days,
        startDate,
        untilDate: daysAgo(-(cs.days - 1)),
        reason: cs.reason,
        resumeMacroTargets: profile.macroTargets,
        baselineWeightLbs: latestWeightLbs != null ? computeBaselineWeightLbs(latestWeightLbs, autoAdjustResult) : undefined,
      },
      calorieAdjustments: [
        ...(profile.calorieAdjustments || []),
        {
          date: startDate,
          previousCalories: profile.macroTargets.calories,
          newCalories: cs.calories,
          reason: cs.reason,
          avgWeeklyChange: autoAdjustResult.avgWeeklyChange,
          kind: 'temporary-correction' as const,
        },
      ],
    });

    setEditCalories(String(correctedMacros.calories));
    setEditProtein(String(correctedMacros.protein));
    setEditCarbs(String(correctedMacros.carbs));
    setEditFat(String(correctedMacros.fat));
    toast(`${cs.days}-day correction started: ${cs.calories} cal/day`, 'success');
    setAutoAdjustResult({ ...autoAdjustResult, adherenceIssue: false });
  };

  const resumeFromCorrection = () => {
    const ov = profile.temporaryCalorieOverride;
    if (!ov) return;
    const recovered = ov.baselineWeightLbs != null && latestWeightLbs != null
      && checkBaselineRecovery(latestWeightLbs, ov.baselineWeightLbs).reached;
    onUpdateProfile(profile.id, {
      macroTargets: ov.resumeMacroTargets,
      temporaryCalorieOverride: undefined,
      calorieAdjustments: [
        ...(profile.calorieAdjustments || []),
        {
          date: new Date().toISOString().split('T')[0],
          previousCalories: profile.macroTargets.calories,
          newCalories: ov.resumeMacroTargets.calories,
          reason: recovered ? 'Resumed normal goal — weight back near baseline' : 'Resumed normal goal after temporary correction',
          avgWeeklyChange: 0,
          kind: 'resume' as const,
        },
      ],
    });
    setEditCalories(String(ov.resumeMacroTargets.calories));
    setEditProtein(String(ov.resumeMacroTargets.protein));
    setEditCarbs(String(ov.resumeMacroTargets.carbs));
    setEditFat(String(ov.resumeMacroTargets.fat));
    toast(`Resumed ${ov.resumeMacroTargets.calories} cal/day`, 'success');
  };

  // Data management
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [showImportConfirm, setShowImportConfirm] = useState(false);
  const [importFile, setImportFile] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [importError, setImportError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // CSV/XLSX import from other apps
  const [csvImportResult, setCsvImportResult] = useState<ImportResult | null>(null);
  const [xlsxImportResults, setXlsxImportResults] = useState<ImportResult[] | null>(null);
  const [csvImporting, setCsvImporting] = useState(false);

  // Delete by date range
  const today = new Date().toISOString().split('T')[0];
  const [showDataCleaner, setShowDataCleaner] = useState(false);
  const [dataCleanFrom, setDataCleanFrom] = useState(today);
  const [dataCleanTo, setDataCleanTo] = useState(today);
  const [dataCleanTypes, setDataCleanTypes] = useState<Record<string, boolean>>({
    workouts: true, nutrition: true, steps: true, measurements: false, checkIns: false,
  });
  const [dataCleanPreview, setDataCleanPreview] = useState<Record<string, number> | null>(null);
  const [dataCleanLoading, setDataCleanLoading] = useState(false);
  const [dataCleanConfirm, setDataCleanConfirm] = useState(false);

  const previewDataRange = useCallback(async () => {
    setDataCleanLoading(true);
    try {
      const db = await getDB();
      const from = dataCleanFrom; const to = dataCleanTo;
      const preview: Record<string, number> = {};
      if (dataCleanTypes.workouts) {
        const all = await getSessionsByProfile(profile.id);
        preview.workouts = all.filter((s) => s.date >= from && s.date <= to).length;
      }
      if (dataCleanTypes.nutrition) {
        const all = await getFoodEntriesByProfile(profile.id);
        preview.nutrition = all.filter((e) => e.date >= from && e.date <= to).length;
      }
      if (dataCleanTypes.steps) {
        const all = await getStepsByProfile(profile.id);
        preview.steps = all.filter((s) => s.date >= from && s.date <= to).length;
      }
      if (dataCleanTypes.measurements) {
        const all = await getMeasurementsByProfile(profile.id);
        preview.measurements = all.filter((m) => m.date >= from && m.date <= to).length;
      }
      if (dataCleanTypes.checkIns) {
        const all = await db.getAllFromIndex('checkIns', 'by-profile', profile.id) as { id: string; date: string }[];
        preview.checkIns = all.filter((c) => c.date >= from && c.date <= to).length;
      }
      setDataCleanPreview(preview);
    } catch (e) {
      console.error(e);
    } finally {
      setDataCleanLoading(false);
    }
  }, [dataCleanFrom, dataCleanTo, dataCleanTypes, profile.id]);

  const executeDataRangeDelete = useCallback(async () => {
    setDataCleanLoading(true);
    try {
      const db = await getDB();
      const from = dataCleanFrom; const to = dataCleanTo;
      let total = 0;
      if (dataCleanTypes.workouts) {
        const all = await getSessionsByProfile(profile.id);
        const toDelete = all.filter((s) => s.date >= from && s.date <= to);
        for (const s of toDelete) await deleteWorkoutSession(s.id);
        total += toDelete.length;
      }
      if (dataCleanTypes.nutrition) {
        const all = await getFoodEntriesByProfile(profile.id);
        const toDelete = all.filter((e) => e.date >= from && e.date <= to);
        for (const e of toDelete) await deleteFoodEntry(e.id);
        total += toDelete.length;
      }
      if (dataCleanTypes.steps) {
        const all = await getStepsByProfile(profile.id);
        const toDelete = all.filter((s) => s.date >= from && s.date <= to);
        for (const s of toDelete) await deleteStepEntry(s.id);
        total += toDelete.length;
      }
      if (dataCleanTypes.measurements) {
        const all = await getMeasurementsByProfile(profile.id);
        const toDelete = all.filter((m) => m.date >= from && m.date <= to);
        for (const m of toDelete) await deleteMeasurement(m.id);
        total += toDelete.length;
      }
      if (dataCleanTypes.checkIns) {
        const all = await db.getAllFromIndex('checkIns', 'by-profile', profile.id) as { id: string; date: string }[];
        const toDelete = all.filter((c) => c.date >= from && c.date <= to);
        for (const c of toDelete) await db.delete('checkIns', c.id);
        total += toDelete.length;
      }
      toast(`Deleted ${total} entries from ${from} to ${to}`, 'success');
      setShowDataCleaner(false);
      setDataCleanPreview(null);
      setDataCleanConfirm(false);
    } catch (e) {
      toast('Delete failed', 'error');
      console.error(e);
    } finally {
      setDataCleanLoading(false);
    }
  }, [dataCleanFrom, dataCleanTo, dataCleanTypes, profile.id]);

  interface ImportHistoryEntry {
    id: string;
    timestamp: string;
    source: string;
    type: string;
    count: number;
    dateRange: { from: string; to: string } | null;
    importedIds: string[];
  }
  const importHistoryKey = profile ? `fitos-import-history-${profile.id}` : '';
  const loadImportHistory = useCallback((): ImportHistoryEntry[] => {
    if (!importHistoryKey) return [];
    try { return JSON.parse(localStorage.getItem(importHistoryKey) || '[]'); } catch { return []; }
  }, [importHistoryKey]);
  const [importHistory, setImportHistory] = useState<ImportHistoryEntry[]>(loadImportHistory);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const saveImportToHistory = useCallback((result: ImportResult) => {
    if (!importHistoryKey || !result.importedIds?.length) return;
    const entry: ImportHistoryEntry = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      source: result.source,
      type: result.type,
      count: result.count,
      dateRange: result.dateRange,
      importedIds: result.importedIds,
    };
    const updated = [entry, ...loadImportHistory()].slice(0, 10);
    setImportHistory(updated);
    localStorage.setItem(importHistoryKey, JSON.stringify(updated));
  }, [importHistoryKey, loadImportHistory]);

  const revertImport = useCallback(async (entry: ImportHistoryEntry) => {
    const storeMap: Record<string, string> = {
      workouts: 'workoutSessions', nutrition: 'foodEntries',
      measurements: 'measurements', steps: 'steps',
    };
    const storeName = storeMap[entry.type];
    if (storeName && entry.importedIds.length > 0) {
      const db = await getDB();
      for (const id of entry.importedIds) {
        try { await (db as unknown as { delete(store: string, key: string): Promise<void> }).delete(storeName, id); } catch { /* already gone */ }
      }
    }
    const updated = importHistory.filter((e) => e.id !== entry.id);
    setImportHistory(updated);
    localStorage.setItem(importHistoryKey, JSON.stringify(updated));
    setRevertingId(null);
    toast(`Removed ${entry.count} ${entry.type} — import undone`, 'success');
  }, [importHistory, importHistoryKey]);

  // Dashboard card config
  const [dashCards, setDashCards] = useState<DashboardCardConfig>(() => getDashboardConfig());
  const [exerciseNames, setExerciseNames] = useState<string[]>([]);

  useEffect(() => {
    getAllPrograms().then((progs) => {
      const names = new Set<string>();
      // The lifts worth offering are the ones the user actually trains: their active
      // program's, plus every standalone workout they train from. Someone who is on a
      // program and also does their own sessions should see both.
      const activeProgramId = profile.activeProgram?.programId;
      const savedWorkouts = progs.filter((p) => p.kind === 'workout');
      const relevantPrograms = activeProgramId
        ? [...progs.filter((p) => p.id === activeProgramId), ...savedWorkouts]
        : progs.filter((p) => !p.isBuiltIn);
      for (const prog of relevantPrograms) {
        for (const day of prog.days) {
          for (const ex of day.exercises) {
            names.add(ex.name);
          }
        }
      }
      setExerciseNames(Array.from(names).sort());
    });
  }, [profile.activeProgram]);

  // Theme
  const [activeTheme, setActiveThemeState] = useState<ThemeId>(getActiveThemeId());

  function handleThemeChange(themeId: ThemeId) {
    setActiveThemeState(themeId);
    setActiveTheme(themeId);
  }

  // Font size
  const [activeFontSize, setActiveFontSizeState] = useState<FontSize>(getActiveFontSize());

  function handleFontSizeChange(size: FontSize) {
    setActiveFontSizeState(size);
    setActiveFontSize(size);
  }


  // Reports
  const [reportPeriod, setReportPeriod] = useState<'week' | 'month' | 'custom'>('week');
  const [reportStartDate, setReportStartDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 7);
    return d.toISOString().split('T')[0];
  });
  const [reportEndDate, setReportEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [reportGenerating, setReportGenerating] = useState(false);

  function handleReportPeriod(period: 'week' | 'month' | 'custom') {
    setReportPeriod(period);
    const now = new Date();
    if (period === 'week') {
      const start = new Date(); start.setDate(now.getDate() - 7);
      setReportStartDate(start.toISOString().split('T')[0]);
      setReportEndDate(now.toISOString().split('T')[0]);
    } else if (period === 'month') {
      const start = new Date(); start.setDate(now.getDate() - 30);
      setReportStartDate(start.toISOString().split('T')[0]);
      setReportEndDate(now.toISOString().split('T')[0]);
    }
  }

  async function handleExportReport(format: 'csv' | 'html') {
    setReportGenerating(true);
    try {
      const data = await generateReport({
        profileId: profile.id, profile, startDate: reportStartDate, endDate: reportEndDate, period: reportPeriod,
      });
      const dateSlug = `${reportStartDate}-to-${reportEndDate}`;
      if (format === 'csv') {
        await downloadFile(generateCSV(data), `ape-report-${dateSlug}.csv`, 'text/csv');
      } else {
        await downloadFile(generateHTMLReport(data), `ape-report-${dateSlug}.html`, 'text/html');
      }
      toast('Report exported!', 'success');
    } catch (err) {
      console.error('Report generation failed:', err);
      toast('Report failed', 'error');
    }
    setReportGenerating(false);
  }

  const updateDashCards = (updates: Partial<DashboardCardConfig>) => {
    const next = { ...dashCards, ...updates };
    setDashCards(next);
    saveDashboardConfig(next);
  };

  // Profile photo cropper
  const [cropperImage, setCropperImage] = useState<string | null>(null);

  // Confirm dialogs
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [deleteConfirmChecked, setDeleteConfirmChecked] = useState(false);

  const toggleSection = (s: Section) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(s)) next.delete(s);
      else next.add(s);
      return next;
    });
  };

  // API Key handlers
  const [reconnectingKey, setReconnectingKey] = useState(false);
  const handleReconnectApiKey = async () => {
    setReconnectingKey(true);
    try {
      const ok = await reconnectApiKey();
      if (ok) setClaudeKey(getApiKey());
    } finally {
      setSessionDiagError(getLastSessionError());
      setReconnectingKey(false);
    }
  };

  const [claudeError, setClaudeError] = useState<string | null>(null);

  const handleSaveClaudeKey = async (): Promise<boolean> => {
    if (!googleUser?.email) return false;
    try {
      if (claudeKey.trim()) {
        await saveApiKey(claudeKey.trim(), googleUser.email);
      } else {
        await deleteApiKey(googleUser.email);
      }
      setClaudeError(null);
      return true;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.error('Failed to save API key:', e);
      setClaudeError(`Couldn't save: ${message}`);
      setClaudeStatus('invalid');
      setTimeout(() => setClaudeStatus('idle'), 5000);
      return false;
    } finally {
      setSessionDiagError(getLastSessionError());
    }
  };

  const handleTestClaude = async () => {
    if (!claudeKey.trim() || !googleUser?.email) return;
    setClaudeStatus('testing');
    setClaudeError(null);
    const saved = await handleSaveClaudeKey();
    if (!saved) return; // error already surfaced by handleSaveClaudeKey
    const { valid, error } = await testClaudeKey(claudeKey.trim());
    setClaudeStatus(valid ? 'valid' : 'invalid');
    if (!valid && error) setClaudeError(error);
    setTimeout(() => setClaudeStatus('idle'), 5000);
  };

  // Keep calories in sync whenever a macro is hand-edited (protein/carbs *4, fat *9)
  const recalcCaloriesFromMacros = (protein: string, carbs: string, fat: string) => {
    const cal = Math.round((parseFloat(protein) || 0) * 4 + (parseFloat(carbs) || 0) * 4 + (parseFloat(fat) || 0) * 9);
    setEditCalories(String(cal));
  };

  // Recalculate macros from body stats
  const handleRecalculate = () => {
    const ageNum = editAge;
    const feetNum = parseInt(editFeet);
    const weightNum = parseFloat(editWeight);
    if (!ageNum || !feetNum || !weightNum) return;

    const stats: BodyStats = {
      gender: editGender,
      age: ageNum,
      heightCm: heightToCm(feetNum, parseInt(editInches) || 0),
      weightKg: editUnits === 'metric' ? weightNum : lbsToKg(weightNum),
      activityLevel: editActivityLevel,
      fitnessGoal: editFitnessGoal,
      bodyFatPercent: editBodyFatPercent ? parseFloat(editBodyFatPercent) : undefined,
    };
    const macros = calculateMacros(stats);
    setEditCalories(String(macros.calories));
    setEditProtein(String(macros.protein));
    setEditCarbs(String(macros.carbs));
    setEditFat(String(macros.fat));
    toast('Macros recalculated from your stats', 'success');
  };

  // Profile save
  const handleSaveProfile = () => {
    const calories = parseInt(editCalories) || 2000;
    const protein = parseInt(editProtein) || 150;
    const carbs = parseInt(editCarbs) || 200;
    const fat = parseInt(editFat) || 65;

    let restDuration = editRestTimer;
    if (showCustomRest) {
      const custom = parseInt(customRest);
      if (!isNaN(custom) && custom > 0) restDuration = custom;
    }

    // Build body stats if we have them
    const ageNum = editAge;
    const feetNum = parseInt(editFeet);
    const weightNum = parseFloat(editWeight);
    let bodyStats: BodyStats | undefined;
    let tdee: number | undefined;
    if (ageNum && feetNum && weightNum) {
      bodyStats = {
        gender: editGender,
        age: ageNum,
        heightCm: heightToCm(feetNum, parseInt(editInches) || 0),
        weightKg: editUnits === 'metric' ? weightNum : lbsToKg(weightNum),
        activityLevel: editActivityLevel,
        fitnessGoal: editFitnessGoal,
        bodyFatPercent: editBodyFatPercent ? parseFloat(editBodyFatPercent) : undefined,
      };
      tdee = calculateTDEE(bodyStats);
    }

    // lastKnownWeight is stored in lbs internally
    const weightInLbs = weightNum
      ? (editUnits === 'metric' ? Math.round(weightNum * 2.20462 * 10) / 10 : weightNum)
      : undefined;

    onUpdateProfile(profile.id, {
      name: editName.trim() || profile.name,
      birthday: editBirthday || undefined,
      goal: editGoal.trim() || GOAL_LABELS[editFitnessGoal],
      units: editUnits,
      measurementUnit: editMeasurementUnit,
      restTimerDuration: restDuration,
      macroTargets: { calories, protein, carbs, fat },
      bodyStats,
      tdee,
      fiberTarget: parseInt(editFiberTarget) || 30,
      stepGoal: parseInt(editStepGoal) || 10000,
      lastKnownWeight: weightInLbs || profile.lastKnownWeight,
    }, { macroTargetEffectiveDate: editEffectiveDate });
    setEditEffectiveDate(new Date().toISOString().split('T')[0]);

    // Sync workout weight display unit with profile units
    saveDashboardConfig({ ...getDashboardConfig(), weightUnit: editUnits === 'metric' ? 'kg' : 'lbs' });

    toast('Settings saved', 'success');
  };

  // Export
  const handleExport = async () => {
    try {
      const data = await exportAllData();
      if (!(await downloadJSON(data, `ape-backup-${todayISO()}.json`))) return;
      markBackupDone();
      toast('Backup saved! Store it in cloud storage for safety.', 'success');
    } catch (err) {
      console.error('Export failed:', err);
    }
  };

  // Import
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportFile(reader.result as string);
      setShowImportConfirm(true);
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleImportConfirm = async () => {
    if (!importFile) return;
    try {
      await importData(importFile, importMode);
      setImportStatus('success');
      setTimeout(() => setImportStatus('idle'), 3000);
      // Push updated data to coach share file automatically after import
      if (myCoachRels.length > 0) {
        syncCoachFiles().catch(() => {});
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Import failed');
      setImportStatus('error');
      setTimeout(() => setImportStatus('idle'), 4000);
    }
    setShowImportConfirm(false);
    setImportFile(null);
  };

  const handleDeleteEverything = async () => {
    if (googleSignedIn) {
      try {
        await deleteCloudDataAndSignOut();
      } catch {
        toast("Couldn't delete your Google Drive data, so nothing was deleted. Check your connection and try again.", 'error');
        return;
      }
    }
    await clearAllData();
    window.location.reload();
  };

  const SectionHeader = ({ section, icon: Icon, title }: { section: Section; icon: typeof Key; title: string }) => (
    <button
      onClick={() => toggleSection(section)}
      className="w-full flex items-center justify-between py-3"
    >
      <div className="flex items-center gap-3">
        <Icon size={18} className="text-text-secondary" />
        <span className="font-semibold text-sm">{title}</span>
      </div>
      {expanded.has(section) ? (
        <ChevronUp size={16} className="text-text-muted" />
      ) : (
        <ChevronDown size={16} className="text-text-muted" />
      )}
    </button>
  );

  const formatLastSynced = (iso: string | null) => {
    if (!iso) return 'Never';
    const diff = Date.now() - new Date(iso).getTime();
    if (diff < 60_000) return 'Just now';
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
    return new Date(iso).toLocaleDateString();
  };

  const syncStatusLabel = () => {
    switch (syncStatus) {
      case 'syncing': return 'Syncing...';
      case 'synced': return 'Synced';
      case 'error': return 'Sync failed';
      case 'waiting': {
        const due = nextReconnectAt(lastSynced);
        return due
          ? `Backs up after ${new Date(due).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          : 'Waiting to back up';
      }
      case 'pending': return 'Waiting to back up';
      case 'behind': return 'Newer changes on Drive';
      case 'held': return 'Waiting for your answer above';
      default: return 'Idle';
    }
  };

  return (
    <div className="space-y-3 pb-24">
      {/* Google Account */}
      <div className="card">
        <SectionHeader section="google" icon={Cloud} title="Google Account" />
        {expanded.has('google') && (
          <div className="space-y-3 pt-2">
            {googleSignedIn && googleUser ? (
              <>
                <div className="flex items-center gap-3 p-3 rounded-xl bg-surface-raised border border-border">
                  {googleUser.picture ? (
                    <img src={googleUser.picture} alt="" className="w-10 h-10 rounded-full" referrerPolicy="no-referrer" />
                  ) : (
                    <div className="w-10 h-10 rounded-full bg-accent-blue/20 flex items-center justify-center">
                      <Cloud size={20} className="text-accent-blue" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate">{googleUser.name}</div>
                    <div className="text-xs text-text-muted truncate">{googleUser.email}</div>
                  </div>
                </div>

                <div className="flex items-center justify-between p-3 rounded-xl bg-surface-raised border border-border">
                  <div className="flex items-center gap-2">
                    {syncStatus === 'syncing' ? (
                      <Loader2Icon size={14} className="animate-spin text-accent-blue" />
                    ) : syncStatus === 'synced' ? (
                      <Check size={14} className="text-success" />
                    ) : syncStatus === 'error' ? (
                      <X size={14} className="text-danger" />
                    ) : syncStatus === 'waiting' ? (
                      <Cloud size={14} className="text-accent-blue" />
                    ) : syncStatus === 'pending' || syncStatus === 'behind' || syncStatus === 'held' ? (
                      <CloudOff size={14} className="text-warning" />
                    ) : (
                      <Cloud size={14} className="text-text-muted" />
                    )}
                    <span className="text-xs text-text-secondary">
                      {syncStatusLabel()}
                    </span>
                  </div>
                  <span className="text-[0.625rem] text-text-muted">
                    Last: {formatLastSynced(lastSynced)}
                  </span>
                </div>

                <button
                  data-sync-action
                  onClick={() => { syncNow(); syncCoachFiles(); }}
                  disabled={syncStatus === 'syncing'}
                  className="btn-secondary w-full flex items-center justify-center gap-2 text-sm disabled:opacity-50"
                >
                  <RefreshCw size={14} className={syncStatus === 'syncing' ? 'animate-spin' : ''} />
                  Sync Now
                </button>

                <p className="text-[0.6875rem] text-text-muted">
                  Changes back up to Google Drive within seconds while Google's connection is open, which lasts about an hour. After that, changes stay saved on this device until 6 hours after the last backup, then your next tap reconnects (a Google window may flash briefly). Tap Sync Now to back up right away. If a backup is overdue, a banner appears at the top.
                </p>

                <div className="p-3 rounded-xl bg-surface-raised border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-text-secondary">Daily backups in Drive</span>
                    <button
                      data-sync-action
                      onClick={async () => {
                        setSnapshotsLoading(true);
                        try {
                          setSnapshots(await listSnapshots());
                        } catch {
                          toast("Couldn't load backups", 'error');
                        } finally {
                          setSnapshotsLoading(false);
                        }
                      }}
                      disabled={snapshotsLoading}
                      className="text-[0.6875rem] text-accent-blue disabled:opacity-50"
                    >
                      {snapshotsLoading ? 'Loading...' : snapshots ? 'Refresh' : 'Show'}
                    </button>
                  </div>
                  <p className="text-[0.6875rem] text-text-muted">
                    One is saved each day you sync, and the last 30 are kept. Progress photos live in your main backup only.
                  </p>
                  {snapshots && (snapshots.length === 0 ? (
                    <p className="text-[0.6875rem] text-text-muted">No daily backups yet.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {snapshots.map((s) => (
                        <li key={s.id} className="flex items-center justify-between text-xs">
                          <span>{formatDate(s.date)}</span>
                          <button
                            data-sync-action
                            onClick={() => setRestoreTarget(s)}
                            className="text-[0.6875rem] text-accent-blue"
                          >
                            Restore
                          </button>
                        </li>
                      ))}
                    </ul>
                  ))}
                </div>
                <ConfirmDialog
                  open={!!restoreTarget}
                  onClose={() => setRestoreTarget(null)}
                  onConfirm={() => {
                    if (!restoreTarget) return;
                    toast('Restoring backup...', 'info');
                    restoreSnapshot(restoreTarget.id).catch(() => toast('Restore failed', 'error'));
                  }}
                  title="Restore this backup?"
                  message={`Adds back anything from ${restoreTarget ? formatDate(restoreTarget.date) : ''} that's missing on this device. Nothing you have now is changed or removed.`}
                  confirmText="Restore"
                />

                <div className="p-3 rounded-xl bg-surface-raised border border-border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-text-secondary">Removed or replaced by sync</span>
                    <button
                      onClick={async () => {
                        try {
                          setBinItems(await listSyncBin());
                        } catch {
                          toast("Couldn't load the list", 'error');
                        }
                      }}
                      className="text-[0.6875rem] text-accent-blue"
                    >
                      {binItems ? 'Refresh' : 'Show'}
                    </button>
                  </div>
                  <p className="text-[0.6875rem] text-text-muted">
                    What sync removed from this device, and the other version whenever the same thing was changed on two devices. Each is kept here for 30 days.
                  </p>
                  {binItems && (binItems.length === 0 ? (
                    <p className="text-[0.6875rem] text-text-muted">Nothing here.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {binItems.map((item) => (
                        <li key={item.id} className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="truncate">{item.label}</div>
                            <div className="text-[0.625rem] text-text-muted">
                              {item.reason === 'removed' ? 'Removed' : 'Other version'} · {formatLastSynced(item.at)}
                            </div>
                          </div>
                          <button
                            onClick={async () => {
                              setBinRestoring(item.id);
                              try {
                                await restoreFromSyncBin(item.id);
                                setBinItems(await listSyncBin());
                                toast('Restored', 'success');
                              } catch {
                                toast('Restore failed', 'error');
                              } finally {
                                setBinRestoring(null);
                              }
                            }}
                            disabled={binRestoring !== null}
                            className="text-[0.6875rem] text-accent-blue shrink-0 disabled:opacity-50"
                          >
                            {binRestoring === item.id ? 'Restoring...' : 'Restore'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ))}
                </div>

                <button
                  onClick={googleSignOut}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm text-text-muted hover:text-danger transition-colors"
                >
                  <CloudOff size={14} />
                  Sign Out of Google
                </button>
              </>
            ) : (
              <>
                <p className="text-[0.6875rem] text-text-muted">
                  Sign in to automatically back up your data to Google Drive. Access your workouts, nutrition, and progress photos from any device.
                </p>
                <button
                  onClick={() => googleSignIn()}
                  disabled={googleLoading}
                  className="w-full flex items-center justify-center gap-3 bg-white text-gray-700 rounded-xl p-3 font-medium text-sm active:scale-[0.98] transition-transform shadow-sm disabled:opacity-60"
                >
                  {googleLoading ? (
                    <Loader2Icon size={16} className="animate-spin" />
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 48 48">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                    </svg>
                  )}
                  {googleLoading ? 'Signing in...' : 'Sign in with Google'}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Coach */}
      {googleSignedIn && (
      <div className="card">
        <SectionHeader section="coach" icon={UserPlus} title="Coach" />
        {expanded.has('coach') && (
          <div className="space-y-4 pt-2">
            {/* Pending coach changes — redirect to Dashboard for review */}
            {pendingChanges && pendingChanges.items && pendingChanges.items.length > 0 && (
              <div className="p-3 rounded-xl bg-accent-orange/10 border border-accent-orange/30 space-y-2">
                <div className="text-sm font-medium text-accent-orange">Coach changes pending</div>
                <p className="text-xs text-text-muted">
                  {pendingChanges.items.length} change{pendingChanges.items.length > 1 ? 's' : ''} to review — accept or deny each on your Dashboard.
                </p>
              </div>
            )}

            {/* Client side — incoming coach invites + active coaches */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">My Coaches</div>

              {/* Pending invites */}
              {pendingInvites.length > 0 && (
                <div className="space-y-2">
                  {pendingInvites.map((invite) => (
                    <div key={invite.id} className="p-3 rounded-xl bg-surface-raised border border-accent-orange/40 space-y-3">
                      <div>
                        <div className="text-sm font-medium">{invite.coachName}</div>
                        <div className="text-[0.625rem] text-text-muted">{invite.coachEmail} wants to coach you</div>
                      </div>
                      <div className="flex gap-2">
                        {(['full', 'readonly'] as const).map((p) => (
                          <button
                            key={p}
                            onClick={() => setInvitePermissions((prev) => ({ ...prev, [invite.id]: p }))}
                            className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors ${
                              (invitePermissions[invite.id] ?? 'full') === p
                                ? p === 'full' ? 'bg-accent-blue/20 text-accent-blue' : 'bg-surface text-text-primary'
                                : 'bg-surface text-text-muted'
                            }`}
                          >
                            {p === 'full' ? 'Full Access' : 'Read Only'}
                          </button>
                        ))}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={async () => {
                            setAcceptingInviteId(invite.id);
                            try {
                              await acceptInvite(invite, invitePermissions[invite.id] ?? 'full');
                              toast(`${invite.coachName} added as coach`, 'success');
                            } catch (err) {
                              const msg = err instanceof Error ? err.message : 'Failed to accept';
                              if (msg.includes('403') || msg.includes('TOKEN_EXPIRED')) {
                                toast('Sign out of Google and sign back in to grant permissions', 'error');
                              } else {
                                toast(msg, 'error');
                              }
                            } finally {
                              setAcceptingInviteId(null);
                            }
                          }}
                          disabled={coachLoading}
                          className="btn-primary flex-1 text-xs disabled:opacity-30 flex items-center justify-center gap-1.5"
                        >
                          {acceptingInviteId === invite.id && <Loader2Icon size={12} className="animate-spin" />}
                          {acceptingInviteId === invite.id ? 'Adding…' : 'Accept'}
                        </button>
                        <button
                          onClick={async () => { await declineInvite(invite); toast('Invite declined', 'success'); }}
                          disabled={coachLoading}
                          className="btn-secondary flex-1 text-xs disabled:opacity-30"
                        >
                          Decline
                        </button>
                        <button
                          onClick={async () => { await blockAndDeclineInvite(invite); toast(`${invite.coachEmail} blocked`, 'success'); }}
                          className="p-2 rounded-lg text-text-muted hover:text-danger hover:bg-danger/10 transition-colors"
                          title="Block this coach"
                        >
                          <UserX size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Existing coaches */}
              {myCoachRels.length > 0 && (
                <div className="space-y-2">
                  {myCoachRels.map((rel) => (
                    <div key={rel.fileId} className="p-3 rounded-xl bg-surface-raised border border-border space-y-1">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm font-medium">{rel.coachEmail}</div>
                          <span className={`text-[0.5625rem] font-medium px-1.5 py-0.5 rounded-full ${
                            rel.permission === 'full' ? 'bg-accent-blue/10 text-accent-blue' : 'bg-surface text-text-muted'
                          }`}>
                            {rel.permission === 'full' ? 'Full Access' : 'Read Only'}
                          </span>
                        </div>
                        <button
                          onClick={async () => { await revokeCoachAccess(rel.fileId); toast('Coach removed', 'success'); }}
                          className="p-1.5 text-text-muted hover:text-danger"
                        >
                          <UserX size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {pendingInvites.length === 0 && myCoachRels.length === 0 && (
                <p className="text-[0.6875rem] text-text-muted">No coaches yet. Ask your coach to send you an invite from their app.</p>
              )}
            </div>

            {/* Coach side — invite clients + manage existing */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">My Clients</div>

              {myClients.length > 0 && (
                <div className="space-y-2">
                  {myClients.map((client) => (
                    <div key={client.fileId} className="p-3 rounded-xl bg-surface-raised border border-border">
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-sm font-medium">{client.clientName || 'Client'}</div>
                          {client.clientEmail && <div className="text-[0.625rem] text-text-muted">{client.clientEmail}</div>}
                        </div>
                        <div className="flex gap-1">
                          <button
                            onClick={async () => {
                              if (!hasCoachScope()) {
                                try { await requestCoachAccess(); } catch {
                                  toast('Drive access required to view client data.', 'error');
                                  return;
                                }
                              }
                              const data = await getClientData(client.fileId);
                              if (data && !data.error) {
                                setViewingClient({ fileId: client.fileId, data });
                                backupClientData(client.fileId, client.clientName || 'Client');
                              } else if (data?.autoRemoved) {
                                toast(data.error || 'Client removed your access', 'info');
                              } else {
                                toast(data?.error || 'Could not load client data', 'error');
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg text-[0.625rem] font-medium bg-accent-blue/10 text-accent-blue"
                          >
                            View
                          </button>
                          <button
                            onClick={async () => {
                              const ok = await backupClientData(client.fileId, client.clientName || 'Client');
                              toast(ok ? 'Client data backed up' : 'Backup failed', ok ? 'success' : 'error');
                            }}
                            className="px-2.5 py-1 rounded-lg text-[0.625rem] font-medium bg-success/10 text-success"
                          >
                            Backup
                          </button>
                          <button
                            onClick={() => { removeClient(client.fileId); toast('Client removed', 'success'); }}
                            className="p-1 rounded-lg text-text-muted hover:text-danger"
                          >
                            <UserX size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Invite client */}
              <div className="space-y-2 pt-1">
                <p className="text-[0.6875rem] text-text-muted">
                  Send a coaching request to a client. They'll see it in their app and choose their access level.
                </p>
                <input
                  type="email"
                  className="input-field text-sm"
                  placeholder="Client's Gmail address"
                  value={inviteClientEmail}
                  onChange={(e) => setInviteClientEmail(e.target.value)}
                />
                <button
                  onClick={async () => {
                    if (!inviteClientEmail.trim() || !googleUser?.email) return;
                    setSendingInvite(true);
                    try {
                      await inviteClient(inviteClientEmail.trim(), googleUser.email, googleUser.name || googleUser.email);
                      toast('Invite sent — waiting for client to accept', 'success');
                      setInviteClientEmail('');
                    } catch (err) {
                      toast(err instanceof Error ? err.message : 'Failed to send invite', 'error');
                    } finally {
                      setSendingInvite(false);
                    }
                  }}
                  disabled={!inviteClientEmail.trim() || sendingInvite}
                  className="btn-primary w-full text-sm disabled:opacity-30"
                >
                  {sendingInvite ? 'Sending…' : 'Send Invite'}
                </button>
              </div>

              {/* Find clients (fallback for existing share-code relationships) */}
              <button
                onClick={async () => {
                  toast('Searching for clients...', 'info');
                  const found = await discoverClients();
                  if (found.length === 0) {
                    toast('No new clients found.', 'info');
                  } else {
                    for (const client of found) {
                      addClient(client.fileId, client.name || client.email, client.email, client.folderId);
                    }
                    toast(`Found ${found.length} client${found.length > 1 ? 's' : ''}!`, 'success');
                  }
                }}
                className="btn-secondary w-full text-sm flex items-center justify-center gap-2"
              >
                Find Clients
              </button>
            </div>

            {/* Blocked coaches */}
            {blockList.length > 0 && (
              <div className="border-t border-border pt-3 space-y-2">
                <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Blocked</div>
                {blockList.map((email) => (
                  <div key={email} className="flex items-center justify-between p-2.5 rounded-xl bg-surface-raised border border-border">
                    <span className="text-xs text-text-muted">{email}</span>
                    <button
                      onClick={() => { unblockCoach(email); toast(`${email} unblocked`, 'success'); }}
                      className="text-[0.625rem] font-medium text-accent-blue"
                    >
                      Unblock
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Coach/Client History — collapsible */}
            {getLog().length > 0 && (
              <div className="border-t border-border pt-3 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowCoachHistory((v) => !v)}
                  className="flex items-center justify-between w-full text-xs font-semibold text-text-secondary uppercase tracking-wider"
                >
                  <span>History ({getLog().length})</span>
                  <ChevronDown size={14} className={`transition-transform ${showCoachHistory ? 'rotate-180' : ''}`} />
                </button>
                {showCoachHistory && (
                  <CoachHistoryComponent log={getLog()} perspective={myCoachRels.length > 0 ? 'client' : 'coach'} />
                )}
              </div>
            )}

          </div>
        )}
      </div>
      )}

      {/* Appearance */}
      <div className="card">
        <SectionHeader section="theme" icon={Palette} title="Appearance" />
        {expanded.has('theme') && (
          <div className="pt-2 space-y-5">
            {/* Theme */}
            <div>
              <p className="text-xs text-text-muted mb-2 font-medium uppercase tracking-wide">Theme</p>
              {(() => {
                const idx = THEMES.findIndex(t => t.id === activeTheme);
                const theme = THEMES[idx] ?? THEMES[0];
                const prev = () => handleThemeChange(THEMES[(idx - 1 + THEMES.length) % THEMES.length].id);
                const next = () => handleThemeChange(THEMES[(idx + 1) % THEMES.length].id);
                return (
                  <div className="flex items-center gap-2">
                    <button onClick={prev} className="p-3 rounded-xl bg-surface-raised text-text-secondary active:scale-95 transition-all">
                      <ChevronLeft size={18} />
                    </button>
                    <div className="flex-1 flex items-center justify-center gap-3 py-3 rounded-xl bg-surface-raised">
                      <div
                        className="w-4 h-4 rounded-full border border-white/20 flex-shrink-0"
                        style={{ backgroundColor: theme.swatch }}
                      />
                      <span className="text-sm font-semibold text-text-primary">{theme.name}</span>
                      <span className="text-xs text-text-muted">{idx + 1}/{THEMES.length}</span>
                    </div>
                    <button onClick={next} className="p-3 rounded-xl bg-surface-raised text-text-secondary active:scale-95 transition-all">
                      <ChevronRight size={18} />
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Text size */}
            <div>
              <p className="text-xs text-text-muted mb-2 font-medium uppercase tracking-wide">Text Size</p>
              <div className="flex gap-2">
                {([['normal', 'A', 'text-sm'], ['large', 'A', 'text-base'], ['xl', 'A', 'text-lg']] as const).map(([size, label, cls]) => (
                  <button
                    key={size}
                    onClick={() => handleFontSizeChange(size)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-3 rounded-xl font-medium transition-all bg-surface-raised ${
                      activeFontSize === size ? 'ring-2 ring-accent-orange text-text-primary' : 'text-text-secondary'
                    }`}
                  >
                    <span className={cls}>{label}</span>
                    <span className="text-xs capitalize">{size === 'normal' ? 'Normal' : size === 'large' ? 'Large' : 'XL'}</span>
                    {activeFontSize === size && <Check size={12} />}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* API Keys */}
      <div className="card">
        <SectionHeader section="api" icon={Key} title="API Keys" />
        {expanded.has('api') && (
          <div className="space-y-5 pt-2">
            {/* USDA Info */}
            <div className="flex items-start gap-2 p-3 rounded-lg bg-success/10 border border-success/20">
              <Check size={14} className="text-success flex-shrink-0 mt-0.5" />
              <p className="text-xs text-text-secondary">
                USDA Food Database is built in — search over 300,000 foods with full nutrition data. No setup required.
              </p>
            </div>

            {/* AI API Key (multi-provider) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="label block">AI API Key</label>
                {claudeKey.trim() && (() => {
                  const p = detectProvider(claudeKey.trim());
                  const labels: Record<string, string> = {
                    anthropic: 'Anthropic', openai: 'OpenAI', openrouter: 'OpenRouter', gemini: 'Gemini',
                  };
                  const colors: Record<string, string> = {
                    anthropic: 'text-orange-400 bg-orange-400/10',
                    openai: 'text-success bg-success/10',
                    openrouter: 'text-accent-blue bg-accent-blue/10',
                    gemini: 'text-yellow-400 bg-yellow-400/10',
                    unknown: 'text-text-muted bg-surface-raised',
                  };
                  return (
                    <span className={`text-[0.625rem] font-semibold px-2 py-0.5 rounded-full ${colors[p] || colors.unknown}`}>
                      {labels[p] || 'Unknown format'}
                    </span>
                  );
                })()}
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showClaudeKey ? 'text' : 'password'}
                    className="input-field pr-10"
                    placeholder="sk-ant-..., sk-or-..., AIza..., sk-..."
                    value={claudeKey}
                    onChange={(e) => {
                      setClaudeKey(e.target.value);
                      setClaudeError(null);
                    }}
                    onBlur={handleSaveClaudeKey}
                  />
                  <button
                    onClick={() => setShowClaudeKey(!showClaudeKey)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text-secondary"
                  >
                    {showClaudeKey ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                <button
                  onClick={handleTestClaude}
                  disabled={!claudeKey.trim() || claudeStatus === 'testing'}
                  className="btn-secondary px-4 py-2 text-xs disabled:opacity-40 flex items-center gap-1.5"
                >
                  {claudeStatus === 'testing' && (
                    <div className="w-3 h-3 border-2 border-text-secondary border-t-transparent rounded-full animate-spin" />
                  )}
                  {claudeStatus === 'valid' && <Check size={14} className="text-success" />}
                  {claudeStatus === 'invalid' && <X size={14} className="text-danger" />}
                  Test
                </button>
              </div>
              <div className="flex items-center justify-between">
                <p className="text-[0.6875rem] text-text-muted">
                  Supports Anthropic, OpenAI, OpenRouter, and Google Gemini
                </p>
                {claudeEnabled && (
                  <span className="text-[0.625rem] font-semibold text-success bg-success/10 px-2 py-0.5 rounded-full">
                    Active
                  </span>
                )}
              </div>
              <p className="text-[0.6875rem] text-text-muted">
                Kept only on this device, locked, and never synced or backed up. Add it on each device you use.
              </p>
              {keyLoadError && !claudeKey.trim() && googleSignedIn && (
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-warning/10 border border-warning/20">
                  <p className="text-[0.6875rem] text-text-secondary">
                    Couldn't reach the old key server to look for your saved key. Reconnect to try again.
                  </p>
                  <button
                    onClick={handleReconnectApiKey}
                    disabled={reconnectingKey}
                    className="btn-secondary px-3 py-1 text-xs whitespace-nowrap disabled:opacity-40"
                  >
                    {reconnectingKey ? 'Reconnecting…' : 'Reconnect'}
                  </button>
                </div>
              )}
              {claudeError && (
                <p className="text-[0.6875rem] text-danger break-words">
                  {claudeError}
                </p>
              )}
              {sessionDiagError && (
                <p className="text-[0.625rem] text-text-muted break-words">
                  Persistence diagnostic: {sessionDiagError}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* TDEE & Auto-Adjust */}
      <div className="card">
        <SectionHeader section="tdee" icon={Calculator} title="Calorie Calculator & Auto-Adjust" />
        {expanded.has('tdee') && (
          <div className="space-y-4 pt-2">
            {/* Current TDEE display */}
            {profile.tdee && (
              <div className="bg-surface-raised rounded-xl p-4 border border-border-light">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-text-secondary font-semibold">YOUR TDEE (MAINTENANCE)</span>
                  <span className="text-xl font-black">{profile.tdee.toLocaleString()} cal</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-text-secondary font-semibold">CURRENT TARGET</span>
                  <span className="text-xl font-black text-accent-orange">
                    {profile.macroTargets.calories.toLocaleString()} cal
                  </span>
                </div>
                {profile.bodyStats && (
                  <div className="mt-2 text-[0.625rem] text-text-muted">
                    Goal: {GOAL_LABELS[profile.bodyStats.fitnessGoal]} ·{' '}
                    {GOAL_DESCRIPTIONS[profile.bodyStats.fitnessGoal]}
                  </div>
                )}
              </div>
            )}

            {/* Auto-adjustment status */}
            <div className="bg-surface-raised rounded-xl p-4 border border-border-light">
              <div className="flex items-center gap-2 mb-2">
                <TrendingUp size={14} className="text-accent-blue" />
                <span className="text-xs font-bold">Auto-Adjustment</span>
              </div>

              {adjustLoading ? (
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <div className="w-3 h-3 border-2 border-text-secondary border-t-transparent rounded-full animate-spin" />
                  Analyzing weight data...
                </div>
              ) : !profile.bodyStats ? (
                <p className="text-xs text-text-muted">
                  Set up your body stats below to enable auto-adjustment.
                </p>
              ) : autoAdjustResult ? (
                <div className="space-y-2">
                  <p className="text-xs text-text-secondary leading-relaxed">
                    {autoAdjustResult.reason}
                  </p>
                  {autoAdjustResult.daysSinceStart > 0 && (
                    <p className="text-[0.625rem] text-text-muted">
                      Based on {autoAdjustResult.daysSinceStart} days of data ·{' '}
                      Avg: {autoAdjustResult.avgWeeklyChange >= 0 ? '+' : ''}
                      {autoAdjustResult.avgWeeklyChange.toFixed(1)} lbs/week ·{' '}
                      Target: {autoAdjustResult.targetWeeklyChange >= 0 ? '+' : ''}
                      {autoAdjustResult.targetWeeklyChange.toFixed(1)} lbs/week
                    </p>
                  )}
                  {autoAdjustResult.shouldAdjust && (
                    <button
                      onClick={applyAutoAdjust}
                      className="w-full bg-accent-blue/15 text-accent-blue font-semibold text-sm rounded-xl px-4 py-2.5 border border-accent-blue/30 active:scale-95 transition-transform"
                    >
                      Apply: {profile.macroTargets.calories} → {autoAdjustResult.newCalories} cal/day
                    </button>
                  )}
                  {autoAdjustResult.adherenceIssue && !profile.temporaryCalorieOverride && (
                    <div className="space-y-2 pt-1 border-t border-border-light">
                      <p className="text-[0.625rem] text-text-muted">
                        Your {profile.macroTargets.calories} cal/day goal looks fine — the trend is explained by not eating at it, not a bad goal.
                      </p>
                      {autoAdjustResult.correctionSuggestion && (
                        <button
                          onClick={startCorrection}
                          className="w-full bg-accent-blue/15 text-accent-blue font-semibold text-sm rounded-xl px-4 py-2.5 border border-accent-blue/30 active:scale-95 transition-transform"
                        >
                          Start {autoAdjustResult.correctionSuggestion.days}-day correction ({autoAdjustResult.correctionSuggestion.calories} cal)
                        </button>
                      )}
                    </div>
                  )}
                  <button
                    onClick={checkAutoAdjust}
                    className="flex items-center gap-1.5 text-[0.625rem] text-text-muted hover:text-text-secondary"
                  >
                    <RefreshCw size={10} /> Re-check
                  </button>
                </div>
              ) : null}
            </div>

            {/* Active/expired temporary correction */}
            {profile.temporaryCalorieOverride && (() => {
              const ov = profile.temporaryCalorieOverride;
              const expired = new Date().toISOString().split('T')[0] > ov.untilDate;
              const recovery = !expired && ov.baselineWeightLbs != null && latestWeightLbs != null
                ? checkBaselineRecovery(latestWeightLbs, ov.baselineWeightLbs)
                : null;
              const readyToResume = expired || !!recovery?.reached;
              return (
                <div className="bg-surface-raised rounded-xl p-4 border border-border-light space-y-2">
                  <div className="flex items-center gap-2">
                    <TrendingUp size={14} className="text-accent-blue" />
                    <span className="text-xs font-bold">
                      {recovery?.reached ? 'Back near baseline' : expired ? 'Correction period ended' : 'Temporary correction active'}
                    </span>
                  </div>
                  <p className="text-xs text-text-secondary leading-relaxed">
                    {recovery?.reached
                      ? `You're back within ${BASELINE_RECOVERY_TOLERANCE_LBS} lb of where you were trending before — no need to finish out the full ${ov.days} days. Resume your normal ${ov.resumeMacroTargets.calories} cal/day goal?`
                      : expired
                      ? `Your ${ov.days}-day correction ended. Resume your normal ${ov.resumeMacroTargets.calories} cal/day goal?`
                      : recovery
                      ? `Eating ${profile.macroTargets.calories} cal/day through ${formatShortDate(ov.untilDate)} — ${Math.abs(recovery.deltaLbs).toFixed(1)} lb${Math.abs(recovery.deltaLbs) === 1 ? '' : 's'} from your pre-correction baseline.`
                      : `Eating ${profile.macroTargets.calories} cal/day through ${formatShortDate(ov.untilDate)}, then back to ${ov.resumeMacroTargets.calories} cal/day.`}
                  </p>
                  <button
                    onClick={resumeFromCorrection}
                    className={
                      readyToResume
                        ? 'w-full bg-accent-blue/15 text-accent-blue font-semibold text-sm rounded-xl px-4 py-2.5 border border-accent-blue/30 active:scale-95 transition-transform'
                        : 'w-full text-xs text-text-muted hover:text-text-secondary py-1'
                    }
                  >
                    Resume {ov.resumeMacroTargets.calories} cal/day now
                  </button>
                </div>
              );
            })()}

            {/* Adjustment history */}
            {profile.calorieAdjustments && profile.calorieAdjustments.length > 0 && (
              <div>
                <label className="label mb-2 block">Adjustment History</label>
                <div className="space-y-1.5">
                  {[...profile.calorieAdjustments].reverse().slice(0, 5).map((adj, i) => (
                    <div key={i} className="bg-surface-raised rounded-lg px-3 py-2 text-xs border border-border-light">
                      <div className="flex justify-between">
                        <span className="text-text-muted">{adj.date}</span>
                        <span className="font-semibold">
                          {adj.previousCalories} → {adj.newCalories} cal
                        </span>
                      </div>
                      <p className="text-text-muted mt-0.5 text-[0.625rem]">{adj.reason}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dashboard Cards */}
      <div className="card">
        <SectionHeader section="dashboard" icon={LayoutDashboard} title="Dashboard Cards" />
        {expanded.has('dashboard') && (
          <div className="space-y-4 pt-2">
            <p className="text-[0.6875rem] text-text-muted">
              Choose which snapshot cards appear on your dashboard. Tap any card to expand its detailed view.
            </p>

            {/* Calories toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Calorie Intake</div>
                <div className="text-[0.6875rem] text-text-muted">Weekly bar graph of daily calories</div>
              </div>
              <button
                onClick={() => updateDashCards({ calories: !dashCards.calories })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.calories ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.calories ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Weight toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Body Weight</div>
                <div className="text-[0.6875rem] text-text-muted">Weight trend line graph</div>
              </div>
              <button
                onClick={() => updateDashCards({ weight: !dashCards.weight })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.weight ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.weight ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Measurements toggle */}
            <div className="space-y-2">
              <div className="flex items-center justify-between py-2">
                <div>
                  <div className="text-sm font-medium">Body Measurement</div>
                  <div className="text-[0.6875rem] text-text-muted">Track a specific measurement</div>
                </div>
                <button
                  onClick={() => updateDashCards({ measurements: !dashCards.measurements })}
                  className={`w-11 h-6 rounded-full transition-colors relative ${
                    dashCards.measurements ? 'bg-accent-blue' : 'bg-surface-raised'
                  }`}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                      dashCards.measurements ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
              {dashCards.measurements && (
                <select
                  className="input-field text-sm"
                  value={dashCards.selectedMeasurement}
                  onChange={(e) => updateDashCards({ selectedMeasurement: e.target.value })}
                >
                  <option value="waist">Waist</option>
                  <option value="chest">Chest</option>
                  <option value="shoulders">Shoulders</option>
                  <option value="leftArm">Left Arm</option>
                  <option value="rightArm">Right Arm</option>
                  <option value="leftThigh">Left Thigh</option>
                  <option value="rightThigh">Right Thigh</option>
                  <option value="hips">Hips</option>
                  <option value="neck">Neck</option>
                </select>
              )}
            </div>

            {/* Lifts toggle */}
            <div className="space-y-2">
              <div className="flex items-center justify-between py-2">
                <div>
                  <div className="text-sm font-medium">Lift Progress</div>
                  <div className="text-[0.6875rem] text-text-muted">Track a specific exercise</div>
                </div>
                <button
                  onClick={() => updateDashCards({ lifts: !dashCards.lifts })}
                  className={`w-11 h-6 rounded-full transition-colors relative ${
                    dashCards.lifts ? 'bg-accent-blue' : 'bg-surface-raised'
                  }`}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                      dashCards.lifts ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
              {dashCards.lifts && (
                exerciseNames.length > 0 ? (
                  <select
                    className="input-field text-sm"
                    value={dashCards.selectedLift}
                    onChange={(e) => updateDashCards({ selectedLift: e.target.value })}
                  >
                    <option value="">Select an exercise...</option>
                    {exerciseNames.map((name) => (
                      <option key={name} value={name}>{name}</option>
                    ))}
                  </select>
                ) : (
                  <p className="text-[0.6875rem] text-text-muted">No exercises found. Save a workout or start a program first.</p>
                )
              )}
            </div>

            {/* Workout counter toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Workout Counter</div>
                <div className="text-[0.6875rem] text-text-muted">Weekly progress ring (requires active program)</div>
              </div>
              <button
                onClick={() => updateDashCards({ workoutCounter: !dashCards.workoutCounter })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.workoutCounter ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.workoutCounter ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Streak toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Day Streak</div>
                <div className="text-[0.6875rem] text-text-muted">Consecutive days with logged activity</div>
              </div>
              <button
                onClick={() => updateDashCards({ streak: !dashCards.streak })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.streak ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.streak ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* PRs toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">PRs This Week</div>
                <div className="text-[0.6875rem] text-text-muted">Count of new personal records this week</div>
              </div>
              <button
                onClick={() => updateDashCards({ prs: !dashCards.prs })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.prs ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.prs ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Check-in reminder toggle */}
            <div className="space-y-2">
              <div className="flex items-center justify-between py-2">
                <div>
                  <div className="text-sm font-medium">Check-In Reminder</div>
                  <div className="text-[0.6875rem] text-text-muted">Reminder to complete your check-in</div>
                </div>
                <button
                  onClick={() => updateDashCards({ checkInReminder: !dashCards.checkInReminder })}
                  className={`w-11 h-6 rounded-full transition-colors relative ${
                    dashCards.checkInReminder ? 'bg-accent-blue' : 'bg-surface-raised'
                  }`}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                      dashCards.checkInReminder ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
              {dashCards.checkInReminder && (
                <select
                  className="input-field text-sm"
                  value={dashCards.checkInFrequency}
                  onChange={(e) => updateDashCards({ checkInFrequency: e.target.value as 'daily' | 'weekly' | 'biweekly' })}
                >
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="biweekly">Every 2 weeks</option>
                </select>
              )}
            </div>

            {/* Calendar toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Activity Calendar</div>
                <div className="text-[0.6875rem] text-text-muted">Monthly view of workouts, nutrition, and check-ins</div>
              </div>
              <button
                onClick={() => updateDashCards({ calendar: !dashCards.calendar })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.calendar ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.calendar ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Water toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Water Intake</div>
                <div className="text-[0.6875rem] text-text-muted">Daily water tracking with quick-add buttons</div>
              </div>
              <button
                onClick={() => updateDashCards({ water: !dashCards.water })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.water ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.water ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Steps toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Steps</div>
                <div className="text-[0.6875rem] text-text-muted">Daily step count with weekly trend</div>
              </div>
              <button
                onClick={() => updateDashCards({ steps: !dashCards.steps })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.steps ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.steps ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* AI Coach toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">AI Coach</div>
                <div className="text-[0.6875rem] text-text-muted">Data-driven suggestions using your Claude API key (~$0.02/use)</div>
              </div>
              <button
                onClick={() => updateDashCards({ aiCoach: !dashCards.aiCoach })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.aiCoach ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.aiCoach ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* Last 7 Days toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">Last 7 Days</div>
                <div className="text-[0.6875rem] text-text-muted">Rolling 7-day summary of workouts, nutrition, and habits</div>
              </div>
              <button
                onClick={() => updateDashCards({ weeklyInsights: !(dashCards.weeklyInsights ?? true) })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  (dashCards.weeklyInsights ?? true) ? 'bg-accent-blue' : 'bg-surface-raised'
                }`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    (dashCards.weeklyInsights ?? true) ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            {/* AI Voice toggle */}
            <div className="flex items-center justify-between py-2">
              <div>
                <div className="text-sm font-medium">AI Voice Mode <span className="text-[0.5625rem] px-1.5 py-0.5 rounded bg-warning/15 text-warning font-semibold ml-1">BETA</span></div>
                <div className="text-[0.6875rem] text-text-muted">{claudeEnabled ? 'Hands-free voice commands — accuracy may vary' : 'Requires Claude API key'}</div>
              </div>
              <button
                onClick={() => claudeEnabled && updateDashCards({ aiVoice: !dashCards.aiVoice })}
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  dashCards.aiVoice && claudeEnabled ? 'bg-accent-blue' : 'bg-surface-raised'
                } ${!claudeEnabled ? 'opacity-40' : ''}`}
              >
                <div
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    dashCards.aiVoice && claudeEnabled ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile Settings */}
      <div className="card">
        <SectionHeader section="profile" icon={User} title="Profile & Body Stats" />
        {expanded.has('profile') && (
          <div className="space-y-4 pt-2">
            {/* Profile Photo */}
            <div className="flex items-center gap-4">
              {profile.profilePhoto ? (
                <img src={profile.profilePhoto} alt={profile.name} className="w-16 h-16 rounded-full object-cover" />
              ) : (
                <div className="w-16 h-16 rounded-full flex items-center justify-center text-white text-xl font-bold" style={{ backgroundColor: profile.avatarColor }}>
                  {profile.name[0]?.toUpperCase()}
                </div>
              )}
              <div className="space-y-1.5">
                <label className="btn-secondary px-4 py-2 text-xs cursor-pointer inline-flex items-center gap-1.5">
                  {profile.profilePhoto ? 'Change Photo' : 'Add Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        setCropperImage(reader.result as string);
                      };
                      reader.readAsDataURL(file);
                      e.target.value = '';
                    }}
                  />
                </label>
                {profile.profilePhoto && (
                  <button
                    onClick={() => onUpdateProfile(profile.id, { profilePhoto: undefined })}
                    className="text-[0.625rem] text-danger block"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>

            {cropperImage && (
              <ImageCropper
                imageSrc={cropperImage}
                onCrop={(dataUrl) => {
                  onUpdateProfile(profile.id, { profilePhoto: dataUrl });
                  setCropperImage(null);
                  toast('Profile photo updated', 'success');
                }}
                onCancel={() => setCropperImage(null)}
              />
            )}

            <div>
              <label className="label mb-1.5 block">Name</label>
              <input
                className="input-field"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>

            {/* Body Stats Section */}
            <div className="border-t border-border pt-4">
              <label className="label mb-3 block">Body Stats</label>

              {/* Gender */}
              <div className="mb-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Sex</label>
                <div className="flex gap-2">
                  {(['male', 'female'] as const).map((g) => (
                    <button
                      key={g}
                      onClick={() => setEditGender(g)}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        editGender === g
                          ? 'bg-accent-orange text-white'
                          : 'bg-surface-raised text-text-secondary border border-border-light'
                      }`}
                    >
                      {g === 'male' ? 'Male' : 'Female'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Birthday + Weight row */}
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Birthday{editAge > 0 ? ` (${editAge} yrs)` : ''}</label>
                  <input
                    type="date"
                    className="input-field text-sm py-2.5"
                    value={editBirthday}
                    onChange={(e) => setEditBirthday(e.target.value)}
                    max={new Date().toISOString().split('T')[0]}
                  />
                </div>
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Weight ({editUnits === 'metric' ? 'kg' : 'lbs'})</label>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="input-field text-sm py-2.5"
                    placeholder="180"
                    value={editWeight}
                    onChange={(e) => setEditWeight(e.target.value)}
                  />
                </div>
              </div>

              {/* Height row */}
              <div className="grid grid-cols-2 gap-3 mb-3">
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Height (ft)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="input-field text-sm py-2.5"
                    placeholder="5"
                    value={editFeet}
                    onChange={(e) => setEditFeet(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Height (in)</label>
                  <input
                    type="number"
                    inputMode="numeric"
                    className="input-field text-sm py-2.5"
                    placeholder="10"
                    value={editInches}
                    onChange={(e) => setEditInches(e.target.value)}
                  />
                </div>
              </div>

              {/* Body Fat % */}
              <div className="mb-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Body Fat % (optional)</label>
                <input
                  type="number"
                  inputMode="decimal"
                  className="input-field text-sm py-2.5"
                  placeholder="Leave blank if unsure"
                  value={editBodyFatPercent}
                  onChange={(e) => setEditBodyFatPercent(e.target.value)}
                />
                <p className="text-[0.5625rem] text-text-muted mt-0.5">
                  Used for lean-mass protein targeting. If blank, 1g protein per cm of height.
                </p>
              </div>

              {/* Activity Level */}
              <div className="mb-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Activity Level</label>
                <select
                  value={editActivityLevel}
                  onChange={(e) => setEditActivityLevel(e.target.value as ActivityLevel)}
                  className="input-field text-sm py-2.5"
                >
                  {(Object.keys(ACTIVITY_LABELS) as ActivityLevel[]).map((level) => (
                    <option key={level} value={level}>
                      {ACTIVITY_LABELS[level]}
                    </option>
                  ))}
                </select>
              </div>

              {/* Fitness Goal */}
              <div className="mb-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Fitness Goal</label>
                <div className="flex gap-2">
                  {(['lose', 'maintain', 'build'] as const).map((g) => (
                    <button
                      key={g}
                      onClick={() => setEditFitnessGoal(g)}
                      className={`flex-1 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                        editFitnessGoal === g
                          ? 'bg-accent-orange text-white'
                          : 'bg-surface-raised text-text-secondary border border-border-light'
                      }`}
                    >
                      {GOAL_LABELS[g]}
                    </button>
                  ))}
                </div>
                <p className="text-[0.625rem] text-text-muted mt-1">
                  {GOAL_DESCRIPTIONS[editFitnessGoal]}
                </p>
              </div>

              {/* Daily Step Goal */}
              <div className="mb-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Daily Step Goal</label>
                <input
                  type="number"
                  inputMode="numeric"
                  className="input-field text-sm py-2.5"
                  placeholder="10000"
                  value={editStepGoal}
                  onChange={(e) => setEditStepGoal(e.target.value)}
                />
              </div>

              {/* Recalculate button */}
              <button
                onClick={handleRecalculate}
                disabled={!editAge || !editBirthday || !editFeet || !editWeight}
                className="w-full bg-accent-blue/15 text-accent-blue font-semibold text-sm rounded-xl px-4 py-2.5 border border-accent-blue/30 active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Calculator size={14} />
                Recalculate Macros from Stats
              </button>
            </div>

            {/* Macro Targets (still manually editable) */}
            <div className="border-t border-border pt-4">
              <label className="label mb-2 block">Macro Targets (editable)</label>
              <div className="mb-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">
                  Effective from
                </label>
                <input
                  type="date"
                  className="input-field text-sm py-2.5"
                  value={editEffectiveDate}
                  max={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setEditEffectiveDate(e.target.value)}
                />
                <p className="text-[0.625rem] text-text-muted mt-1">
                  Backdate this if the change already took effect earlier — history before this date keeps your old target.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">
                    Calories (kcal)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="input-field text-sm py-2.5"
                    value={editCalories}
                    onChange={(e) => setEditCalories(e.target.value)}
                  />
                </div>
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">
                    Protein (g)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="input-field text-sm py-2.5"
                    value={editProtein}
                    onChange={(e) => { setEditProtein(e.target.value); recalcCaloriesFromMacros(e.target.value, editCarbs, editFat); }}
                  />
                </div>
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">
                    Carbs (g)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="input-field text-sm py-2.5"
                    value={editCarbs}
                    onChange={(e) => { setEditCarbs(e.target.value); recalcCaloriesFromMacros(editProtein, e.target.value, editFat); }}
                  />
                </div>
                <div>
                  <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">
                    Fat (g)
                  </label>
                  <input
                    type="number"
                    inputMode="decimal"
                    className="input-field text-sm py-2.5"
                    value={editFat}
                    onChange={(e) => { setEditFat(e.target.value); recalcCaloriesFromMacros(editProtein, editCarbs, e.target.value); }}
                  />
                </div>
              </div>
              <div className="mt-3">
                <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">
                  Fiber Target (g)
                </label>
                <input
                  type="number"
                  inputMode="decimal"
                  className="input-field text-sm py-2.5"
                  value={editFiberTarget}
                  onChange={(e) => setEditFiberTarget(e.target.value)}
                />
              </div>
            </div>

            {/* Goal History */}
            <div className="border-t border-border pt-4">
              <div className="flex items-center justify-between mb-1.5">
                <label className="label">Goal History</label>
                <button onClick={openAddHistoryEntry} className="text-[0.625rem] text-accent-blue font-medium">
                  + Add Period
                </button>
              </div>
              <p className="text-[0.625rem] text-text-muted mb-2">
                Each period applies from its start date until the next one begins. Tap one to fix its date or numbers.
              </p>
              <div className="space-y-1.5">
                {sortedHistory.length === 0 && (
                  <p className="text-xs text-text-muted text-center py-2">No tracked history yet</p>
                )}
                {sortedHistory.map((entry, i) => {
                  const nextEntry = sortedHistory[i + 1];
                  const isOngoing = !nextEntry;
                  return (
                    <button
                      key={entry.date}
                      onClick={() => openEditHistoryEntry(entry)}
                      className="w-full text-left bg-surface-raised rounded-lg px-3 py-2 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium">
                          {formatShortDate(entry.date)} {isOngoing ? '– ongoing' : `– ${formatShortDate(nextEntry.date)}`}
                        </div>
                        <div className="text-[0.625rem] text-text-muted truncate">
                          {entry.macroTargets.calories} cal · P{entry.macroTargets.protein}g · C{entry.macroTargets.carbs}g · F{entry.macroTargets.fat}g
                          {entry.fitnessGoal && ` · ${GOAL_LABELS[entry.fitnessGoal]}`}
                        </div>
                      </div>
                      <ChevronRight size={14} className="text-text-muted shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Other settings */}
            <div className="border-t border-border pt-4">
              <div className="mb-3">
                <label className="label mb-1.5 block">Units</label>
                <div className="flex gap-2">
                  {(['imperial', 'metric'] as const).map((u) => (
                    <button
                      key={u}
                      onClick={() => {
                        if (u === editUnits) return;
                        const w = parseFloat(editWeight);
                        if (!isNaN(w) && w > 0) {
                          if (u === 'metric') setEditWeight(String(Math.round(w * 0.453592 * 10) / 10));
                          else setEditWeight(String(Math.round(w * 2.20462)));
                        }
                        setEditUnits(u);
                      }}
                      className={`flex-1 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                        editUnits === u
                          ? 'bg-accent-blue text-white'
                          : 'bg-surface-raised text-text-secondary border border-border-light'
                      }`}
                    >
                      {u === 'imperial' ? 'Imperial (lbs)' : 'Metric (kg)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-3">
                <label className="label mb-1.5 block">Measurement Units</label>
                <div className="flex gap-2">
                  {(['in', 'cm'] as const).map((u) => (
                    <button
                      key={u}
                      onClick={() => setEditMeasurementUnit(u)}
                      className={`flex-1 py-2.5 text-xs font-semibold rounded-lg transition-colors ${
                        editMeasurementUnit === u
                          ? 'bg-accent-blue text-white'
                          : 'bg-surface-raised text-text-secondary border border-border-light'
                      }`}
                    >
                      {u === 'in' ? 'Inches (in)' : 'Centimeters (cm)'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mb-3">
                <label className="label mb-1.5 block">Rest Timer (seconds)</label>
                <div className="flex gap-2 flex-wrap">
                  {REST_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      onClick={() => {
                        setEditRestTimer(sec);
                        setShowCustomRest(false);
                      }}
                      className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                        editRestTimer === sec && !showCustomRest
                          ? 'bg-accent-blue text-white'
                          : 'bg-surface-raised text-text-secondary border border-border-light'
                      }`}
                    >
                      {sec === 0 ? 'None' : `${sec}s`}
                    </button>
                  ))}
                  <button
                    onClick={() => setShowCustomRest(true)}
                    className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors ${
                      showCustomRest
                        ? 'bg-accent-blue text-white'
                        : 'bg-surface-raised text-text-secondary border border-border-light'
                    }`}
                  >
                    Custom
                  </button>
                </div>
                {showCustomRest && (
                  <input
                    type="number"
                    inputMode="decimal"
                    className="input-field mt-2"
                    placeholder="Custom seconds"
                    value={customRest}
                    onChange={(e) => setCustomRest(e.target.value)}
                  />
                )}
              </div>
            </div>

            <button onClick={handleSaveProfile} className="btn-primary w-full">
              Save All Settings
            </button>
          </div>
        )}
      </div>

      {/* Coach Reports */}
      <div className="card">
        <SectionHeader section="reports" icon={FileText} title="Reports & Export" />
        {expanded.has('reports') && (
          <div className="space-y-4 pt-2">
            <p className="text-[0.6875rem] text-text-muted">
              Generate a full report of your workouts, nutrition, body weight, and measurements. Share with your coach or save for your records.
            </p>

            {/* Period selector */}
            <div>
              <label className="label mb-1.5 block">Report Period</label>
              <div className="flex gap-1.5">
                {([
                  { key: 'week' as const, label: 'Last 7 Days' },
                  { key: 'month' as const, label: 'Last 30 Days' },
                  { key: 'custom' as const, label: 'Custom' },
                ]).map((p) => (
                  <button
                    key={p.key}
                    onClick={() => handleReportPeriod(p.key)}
                    className={`flex-1 py-2 rounded-lg text-xs font-medium transition-colors ${
                      reportPeriod === p.key ? 'bg-accent-blue text-white' : 'bg-surface-raised text-text-secondary'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Custom date range */}
            {reportPeriod === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="label mb-1 block">From</label>
                  <input type="date" className="input-field text-sm" value={reportStartDate} onChange={(e) => setReportStartDate(e.target.value)} />
                </div>
                <div>
                  <label className="label mb-1 block">To</label>
                  <input type="date" className="input-field text-sm" value={reportEndDate} onChange={(e) => setReportEndDate(e.target.value)} />
                </div>
              </div>
            )}

            {/* What's included */}
            <div className="bg-surface-raised rounded-xl p-3">
              <div className="text-[0.625rem] font-medium text-text-secondary mb-1.5">Report includes:</div>
              <div className="grid grid-cols-2 gap-1 text-[0.625rem] text-text-muted">
                <span>✓ Daily nutrition log</span>
                <span>✓ Macro averages</span>
                <span>✓ Workout sessions</span>
                <span>✓ Exercise details & sets</span>
                <span>✓ Volume & duration</span>
                <span>✓ Body weight trend</span>
                <span>✓ Body measurements</span>
                <span>✓ Session notes</span>
              </div>
            </div>

            {/* Export buttons */}
            <div className="space-y-2">
              <button
                onClick={async () => {
                  setReportGenerating(true);
                  try {
                    const data = await generateReport({ profileId: profile.id, profile, startDate: reportStartDate, endDate: reportEndDate, period: reportPeriod });
                    await generatePDFReport(data);
                    toast('PDF downloaded!', 'success');
                  } catch { toast('PDF generation failed', 'error'); }
                  setReportGenerating(false);
                }}
                disabled={reportGenerating}
                className="btn-primary w-full flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {reportGenerating ? <Loader2Icon size={16} className="animate-spin" /> : <Download size={16} />}
                Download PDF
              </button>
              <button
                onClick={() => handleExportReport('html')}
                disabled={reportGenerating}
                className="btn-secondary w-full flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <FileText size={16} />
                Download HTML Report
              </button>
              <button
                onClick={() => handleExportReport('csv')}
                disabled={reportGenerating}
                className="btn-secondary w-full flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Download size={16} />
                Download Spreadsheet (CSV)
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Data Management */}
      <div className="card">
        <SectionHeader section="data" icon={Database} title="Data Management" />
        {expanded.has('data') && (
          <div className="space-y-4 pt-2">
            {googleSignedIn && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-success/10 border border-success/20">
                <Cloud size={14} className="text-success flex-shrink-0 mt-0.5" />
                <p className="text-xs text-text-secondary">
                  Your data is automatically syncing to Google Drive. Manual export is still available as an additional backup.
                </p>
              </div>
            )}
            {/* Automatic backup — local-only profiles (Google-linked ones use Drive) */}
            {localBackup.enabled && (
              <div className="space-y-2">
                <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Automatic Backup</div>
                {!localBackup.folderSupported ? (
                  <p className="text-[0.6875rem] text-text-muted">
                    This profile is stored only in this browser, and clearing the browser's site data erases it. This browser can't save to a folder automatically, so export a backup file below. The dashboard reminds you once your last one is a week old.
                  </p>
                ) : localBackup.folderName ? (
                  <>
                    <p className="text-[0.6875rem] text-text-muted">
                      Saving a backup file to “{localBackup.folderName}” after every change. The last 30 days are kept.
                    </p>
                    <div className="flex gap-2">
                      <button onClick={() => localBackup.chooseFolder()} className="btn-secondary flex-1 text-sm">
                        Change folder
                      </button>
                      <button onClick={() => localBackup.stopFolderBackup()} className="btn-secondary flex-1 text-sm">
                        Stop
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-[0.6875rem] text-text-muted">
                      This profile is stored only in this browser, and clearing the browser's site data erases it. Pick a folder once and APE keeps a backup file there automatically.
                    </p>
                    <button
                      onClick={() => localBackup.chooseFolder()}
                      className="btn-primary w-full flex items-center justify-center gap-2"
                    >
                      <FolderOpen size={16} />
                      Choose Backup Folder
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Backup section */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Full Backup</div>
              <p className="text-[0.6875rem] text-text-muted">
                Export everything (workouts, nutrition, measurements, check-ins, steps, water, progress photos, programs, food library and settings) to a file. API keys are never included.
              </p>
              {getLastBackupDate() && (
                <p className="text-[0.625rem] text-text-muted">
                  Last backup: {getLastBackupDate()}
                </p>
              )}
              <button
                onClick={handleExport}
                className="btn-primary w-full flex items-center justify-center gap-2"
              >
                <Download size={16} />
                Export All Data
              </button>

              <div className="flex gap-2">
                {(['merge', 'replace'] as const).map((m) => (
                  <button
                    key={m}
                    onClick={() => setImportMode(m)}
                    className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                      importMode === m
                        ? 'bg-accent-blue text-white'
                        : 'bg-surface-raised text-text-secondary border border-border-light'
                    }`}
                  >
                    {m === 'merge' ? 'Merge' : 'Replace'}
                  </button>
                ))}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleFileSelect}
                className="hidden"
                id="import-file"
              />
              <label
                htmlFor="import-file"
                className="btn-secondary w-full flex items-center justify-center gap-2 cursor-pointer"
              >
                <Upload size={16} />
                Import Data
              </label>

              {importStatus === 'success' && (
                <p className="text-xs text-success font-semibold text-center">
                  Data imported successfully!
                </p>
              )}
              {importStatus === 'error' && (
                <p className="text-xs text-danger font-semibold text-center">
                  {importError}
                </p>
              )}
            </div>

            {/* Programs import/export */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Programs</div>
              <p className="text-[0.6875rem] text-text-muted">
                Share programs with others or import programs people send you.
              </p>
              <button
                onClick={async () => {
                  try {
                    const data = await exportAllPrograms();
                    const date = new Date().toISOString().split('T')[0];
                    await downloadJSON(data, `ape-programs-${date}.json`);
                    toast('Programs exported!', 'success');
                  } catch {
                    toast('Export failed', 'error');
                  }
                }}
                className="btn-secondary w-full flex items-center justify-center gap-2 text-sm"
              >
                <Download size={14} />
                Export My Programs
              </button>
              <label className="btn-secondary w-full flex items-center justify-center gap-2 cursor-pointer text-sm">
                <Upload size={14} />
                Import Program
                <input
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                      try {
                        const count = await importProgramsBundle(reader.result as string);
                        toast(`Imported ${count} program${count > 1 ? 's' : ''}!`, 'success');
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Import failed', 'error');
                      }
                    };
                    reader.readAsText(file);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {/* Custom foods export */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Food Library</div>
              <p className="text-[0.6875rem] text-text-muted">
                Export your custom foods as a shareable library. Other APE users can import it to get all your foods in their search.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={async () => {
                    try {
                      const data = await exportCustomFoods(profile.id);
                      const date = new Date().toISOString().split('T')[0];
                      await downloadJSON(data, `ape-food-library-${date}.json`);
                      toast('Food library exported!', 'success');
                    } catch {
                      toast('Export failed', 'error');
                    }
                  }}
                  className="btn-secondary flex-1 flex items-center justify-center gap-2 text-sm"
                >
                  <Download size={14} />
                  Export
                </button>
                <label className="btn-secondary flex-1 flex items-center justify-center gap-2 cursor-pointer text-sm">
                  <Upload size={14} />
                  Import
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const reader = new FileReader();
                      reader.onload = () => {
                        try {
                          const result = importCustomFoods(reader.result as string, profile.id);
                          const parts = [];
                          if (result.foods > 0) parts.push(`${result.foods} food${result.foods !== 1 ? 's' : ''}`);
                          if (result.recipes > 0) parts.push(`${result.recipes} recipe${result.recipes !== 1 ? 's' : ''}`);
                          toast(`Imported ${parts.join(' and ')} to your library!`, 'success');
                        } catch (err) {
                          toast(err instanceof Error ? err.message : 'Import failed', 'error');
                        }
                      };
                      reader.readAsText(file);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Import from Other Apps */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Import from Other Apps</div>
              <p className="text-[0.6875rem] text-text-muted">
                Import workout history, nutrition, measurements, steps, recipes, and more. Supports Strong, Hevy, FitNotes, MyFitnessPal, and MacroFactor (CSV or XLSX).
              </p>
              <label className={`btn-secondary w-full flex items-center justify-center gap-2 cursor-pointer text-sm ${csvImporting ? 'opacity-50 pointer-events-none' : ''}`}>
                <Upload size={14} />
                {csvImporting ? 'Importing...' : 'Import CSV / XLSX'}
                <input
                  type="file"
                  accept=".csv,.txt,.xlsx,.xls"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setCsvImporting(true);
                    setCsvImportResult(null);
                    setXlsxImportResults(null);

                    const isXlsx = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');

                    if (isXlsx) {
                      const buffer = await file.arrayBuffer();
                      try {
                        const results = await importMacroFactorXLSX(buffer, profile.id);
                        setXlsxImportResults(results);
                        const totalImported = results.reduce((s, r) => s + r.count, 0);
                        const sheetsWithData = results.filter((r) => r.count > 0).length;
                        if (totalImported > 0) {
                          toast(`Imported data from ${sheetsWithData} sheets (${totalImported} total items)`, 'success');
                          if (myCoachRels.length > 0) {
                            syncCoachFiles().catch(() => {});
                          }
                        } else {
                          toast('No new data to import (all duplicates or empty)', 'info');
                        }
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'XLSX import failed', 'error');
                      } finally {
                        setCsvImporting(false);
                      }
                      e.target.value = '';
                      return;
                    }

                    const reader = new FileReader();
                    reader.onload = async () => {
                      try {
                        const text = reader.result as string;
                        const result = await importCSV(text, profile.id);
                        setCsvImportResult(result);
                        if (result.count > 0) {
                          const typeLabel = { workouts: 'workout sessions', nutrition: 'nutrition entries', measurements: 'measurements', steps: 'step entries', recipes: 'recipes', foods: 'foods', skipped: 'items' }[result.type] || 'items';
                          toast(`Imported ${result.count} ${typeLabel} from ${getSourceLabel(result.source)}`, 'success');
                          saveImportToHistory(result);
                          if (myCoachRels.length > 0) {
                            syncCoachFiles().catch(() => {});
                          }
                        } else if (result.errors.length > 0) {
                          toast(result.errors[0], 'error');
                        } else if (result.skipped > 0) {
                          toast(`All ${result.skipped} entries already exist`, 'info');
                        }
                      } catch (err) {
                        toast(err instanceof Error ? err.message : 'Import failed', 'error');
                      } finally {
                        setCsvImporting(false);
                      }
                    };
                    reader.readAsText(file);
                    e.target.value = '';
                  }}
                />
              </label>

              {csvImportResult && (
                <div className={`rounded-xl p-3 text-xs space-y-1 ${
                  csvImportResult.count > 0 ? 'bg-success/10 border border-success/20' :
                  csvImportResult.errors.length > 0 ? 'bg-danger/10 border border-danger/20' :
                  'bg-surface-raised border border-border-light'
                }`}>
                  <div className="font-semibold">
                    {getSourceLabel(csvImportResult.source)} — {
                      { workouts: 'Workouts', nutrition: 'Nutrition', measurements: 'Measurements', steps: 'Steps', recipes: 'Recipes', foods: 'Food Library', skipped: 'Skipped' }[csvImportResult.type]
                    }
                  </div>
                  {csvImportResult.count > 0 && (
                    <div className="text-text-secondary">
                      {csvImportResult.count} {csvImportResult.type === 'workouts' ? 'sessions' : csvImportResult.type === 'measurements' ? 'measurements' : csvImportResult.type === 'steps' ? 'step entries' : csvImportResult.type === 'recipes' ? 'recipes' : csvImportResult.type === 'foods' ? 'foods' : 'entries'} imported
                      {csvImportResult.dateRange && ` (${csvImportResult.dateRange.from} to ${csvImportResult.dateRange.to})`}
                    </div>
                  )}
                  {csvImportResult.details && (
                    <div className="text-text-muted">{csvImportResult.details}</div>
                  )}
                  {csvImportResult.skipped > 0 && (
                    <div className="text-text-muted">{csvImportResult.skipped} duplicates skipped</div>
                  )}
                  {csvImportResult.errors.length > 0 && (
                    <div className="text-danger">{csvImportResult.errors.join('; ')}</div>
                  )}
                </div>
              )}

              {xlsxImportResults && (
                <div className="rounded-xl border border-border-light overflow-hidden">
                  {xlsxImportResults.filter((r) => r.count > 0 || r.type === 'skipped').map((r, i) => (
                    <div key={i} className={`px-3 py-2 text-xs border-b border-border/50 last:border-0 ${r.count > 0 ? 'bg-success/5' : 'bg-surface-raised'}`}>
                      <div className="flex justify-between">
                        <span className="font-medium">{r.details || r.type}</span>
                        <span className={r.count > 0 ? 'text-success font-semibold' : 'text-text-muted'}>{r.count > 0 ? `+${r.count}` : 'skipped'}</span>
                      </div>
                    </div>
                  ))}
                  <div className="px-3 py-2 text-xs bg-surface font-semibold flex justify-between">
                    <span>Total</span>
                    <span className="text-success">{xlsxImportResults.reduce((s, r) => s + r.count, 0)} items imported</span>
                  </div>
                </div>
              )}

              <div className="text-[0.625rem] text-text-muted space-y-1">
                <p><span className="font-semibold">Workouts:</span> Strong, Hevy, FitNotes CSV</p>
                <p><span className="font-semibold">Nutrition:</span> MyFitnessPal, MacroFactor CSV</p>
                <p><span className="font-semibold">MacroFactor XLSX:</span> Import all data at once — weight, body metrics, steps, recipes, foods, micronutrients</p>
                <p>Existing data on matching dates will not be overwritten.</p>
              </div>

              {/* Import History + Revert */}
              {importHistory.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[0.625rem] font-semibold text-text-secondary uppercase tracking-wider">
                    <History size={11} />
                    Import History
                  </div>
                  <div className="space-y-1">
                    {importHistory.map((entry) => (
                      <div key={entry.id} className="rounded-xl bg-surface-raised border border-border-light px-3 py-2 text-[0.6875rem]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium truncate capitalize">
                              {getSourceLabel(entry.source as ImportSource)} — {entry.type}
                            </div>
                            <div className="text-text-muted">
                              {entry.count} {entry.type === 'workouts' ? 'sessions' : entry.type === 'measurements' ? 'measurements' : entry.type === 'steps' ? 'step entries' : 'entries'}
                              {entry.dateRange && ` · ${entry.dateRange.from} → ${entry.dateRange.to}`}
                            </div>
                            <div className="text-text-muted/70">{new Date(entry.timestamp).toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                          </div>
                          {revertingId === entry.id ? (
                            <div className="flex gap-1 shrink-0">
                              <button
                                onClick={() => revertImport(entry)}
                                className="px-2 py-1 rounded-lg bg-danger text-white text-[0.625rem] font-semibold"
                              >
                                Confirm
                              </button>
                              <button
                                onClick={() => setRevertingId(null)}
                                className="px-2 py-1 rounded-lg bg-surface border border-border text-[0.625rem]"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setRevertingId(entry.id)}
                              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-surface border border-border text-[0.625rem] text-text-secondary hover:text-danger hover:border-danger transition-colors shrink-0"
                            >
                              <RotateCcw size={10} />
                              Revert
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Delete by date range */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-semibold text-text-secondary uppercase tracking-wider">Delete Entries by Date</div>
              <p className="text-[0.6875rem] text-text-muted">
                Remove specific data entries from a date or date range. Useful for fixing bad imports.
              </p>
              {!showDataCleaner ? (
                <button
                  onClick={() => setShowDataCleaner(true)}
                  className="btn-secondary w-full flex items-center justify-center gap-2"
                >
                  <Trash2 size={14} />
                  Delete Entries by Date
                </button>
              ) : (
                <div className="rounded-xl border border-border bg-surface-raised p-3 space-y-3">
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">From</label>
                      <input
                        type="date"
                        value={dataCleanFrom}
                        onChange={(e) => { setDataCleanFrom(e.target.value); setDataCleanPreview(null); setDataCleanConfirm(false); }}
                        className="input-field text-xs py-1.5 w-full"
                      />
                    </div>
                    <div className="flex-1">
                      <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">To</label>
                      <input
                        type="date"
                        value={dataCleanTo}
                        onChange={(e) => { setDataCleanTo(e.target.value); setDataCleanPreview(null); setDataCleanConfirm(false); }}
                        className="input-field text-xs py-1.5 w-full"
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="text-[0.625rem] text-text-muted font-semibold">Data types to delete:</div>
                    {([['workouts', 'Workouts'], ['nutrition', 'Nutrition entries'], ['steps', 'Steps'], ['measurements', 'Measurements / Weight'], ['checkIns', 'Check-ins']] as [string, string][]).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={dataCleanTypes[key]}
                          onChange={(e) => { setDataCleanTypes((prev) => ({ ...prev, [key]: e.target.checked })); setDataCleanPreview(null); setDataCleanConfirm(false); }}
                          className="rounded"
                        />
                        <span className="text-xs">{label}</span>
                      </label>
                    ))}
                  </div>
                  {dataCleanPreview && (
                    <div className="rounded-lg bg-surface border border-border-light p-2.5 space-y-1">
                      <div className="text-[0.625rem] font-semibold text-text-secondary">Preview — entries that will be deleted:</div>
                      {Object.entries(dataCleanPreview).map(([key, count]) => (
                        <div key={key} className="flex justify-between text-[0.6875rem]">
                          <span className="capitalize text-text-secondary">{key === 'checkIns' ? 'Check-ins' : key.charAt(0).toUpperCase() + key.slice(1)}</span>
                          <span className={count > 0 ? 'font-semibold text-danger' : 'text-text-muted'}>{count} {count === 1 ? 'entry' : 'entries'}</span>
                        </div>
                      ))}
                      {Object.values(dataCleanPreview).every((n) => n === 0) && (
                        <div className="text-[0.6875rem] text-text-muted">No entries found in this range.</div>
                      )}
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      onClick={() => { setShowDataCleaner(false); setDataCleanPreview(null); setDataCleanConfirm(false); }}
                      className="flex-1 py-2 text-xs font-semibold rounded-lg bg-surface border border-border text-text-secondary"
                    >
                      Cancel
                    </button>
                    {!dataCleanPreview ? (
                      <button
                        onClick={previewDataRange}
                        disabled={dataCleanLoading || !Object.values(dataCleanTypes).some(Boolean)}
                        className="flex-1 py-2 text-xs font-semibold rounded-lg bg-accent-blue text-white disabled:opacity-50"
                      >
                        {dataCleanLoading ? 'Loading…' : 'Preview'}
                      </button>
                    ) : !dataCleanConfirm ? (
                      <button
                        onClick={() => setDataCleanConfirm(true)}
                        disabled={Object.values(dataCleanPreview).every((n) => n === 0)}
                        className="flex-1 py-2 text-xs font-semibold rounded-lg bg-danger text-white disabled:opacity-40"
                      >
                        Delete
                      </button>
                    ) : (
                      <button
                        onClick={executeDataRangeDelete}
                        disabled={dataCleanLoading}
                        className="flex-1 py-2 text-xs font-bold rounded-lg bg-danger text-white disabled:opacity-50 animate-pulse"
                      >
                        {dataCleanLoading ? 'Deleting…' : 'Confirm Delete'}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Danger zone */}
            <div className="border-t border-border pt-3 space-y-2">
              <div className="text-xs font-semibold text-danger uppercase tracking-wider">Danger Zone</div>
              <button
                onClick={() => { setShowDeleteAccount(true); setDeleteConfirmChecked(false); }}
                className="w-full font-semibold rounded-xl px-6 py-3 active:scale-95 transition-transform bg-danger text-white flex items-center justify-center gap-2 text-sm"
              >
                <Trash2 size={14} />
                Delete Account & All Data
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile Management */}
      <div className="card">
        <SectionHeader section="profiles" icon={Users} title="Profile Management" />
        {expanded.has('profiles') && (
          <div className="space-y-2 pt-2">
            {profiles.map((p) => (
              <div
                key={p.id}
                className={`flex items-center justify-between p-3 rounded-xl border ${
                  p.id === profile.id
                    ? 'border-accent-blue/30 bg-accent-blue/5'
                    : 'border-border-light bg-surface-raised'
                }`}
              >
                <div className="flex items-center gap-3">
                  {p.profilePhoto ? (
                    <img src={p.profilePhoto} alt={p.name} className="w-8 h-8 rounded-full object-cover" />
                  ) : (
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold"
                      style={{ backgroundColor: p.avatarColor }}
                    >
                      {p.name[0]?.toUpperCase()}
                    </div>
                  )}
                  <div>
                    <span className="text-sm font-semibold">{p.name}</span>
                    {p.id === profile.id && (
                      <span className="text-[0.625rem] text-accent-blue font-semibold ml-2">
                        Active
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}

            <button
              onClick={onLogout}
              className="btn-secondary w-full flex items-center justify-center gap-2 mt-3"
            >
              <LogOut size={16} />
              Switch Profile
            </button>
          </div>
        )}
      </div>

      {/* About */}
      <div className="card">
        <SectionHeader section="about" icon={Info} title="About" />
        {expanded.has('about') && (
          <div className="pt-4 pb-2 space-y-4">
            {/* Identity */}
            <div className="text-center space-y-1.5">
              <img src={`${import.meta.env.BASE_URL}logo.png`} alt="APE" className="h-14 mx-auto invert brightness-200" />
              <p className="text-[0.6875rem] text-text-muted tracking-[0.15em] uppercase">
                Aesthetic Physique Enthusiast Application
              </p>
              <p className="text-[0.625rem] text-text-muted">
                &copy; 2025&ndash;2026 NARBE LLC. All rights reserved.
              </p>
            </div>

            {/* Tagline callout */}
            <div className="p-4 rounded-xl bg-surface-raised border border-border">
              <p className="text-xs text-text-secondary leading-relaxed italic">
                "APE is the only fitness app that puts AI in your hands — literally. Bring your own API key from any major AI provider and unlock AI-powered food scanning and coaching with no subscription, no data sold, and no lock-in. Your key. Your data. Your gains."
              </p>
            </div>

            {/* Links */}
            <div className="space-y-2.5">
              <a
                href="https://github.com/NARBEHOUSE/apeapp"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-accent-blue hover:underline"
              >
                <ExternalLink size={13} />
                View source on GitHub
              </a>
              <a href="#/privacy" className="flex items-center gap-2 text-sm text-accent-blue hover:underline">
                Privacy Policy
              </a>
              <a
                href="https://shop.apenthusiast.com/pages/tips"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-accent-blue hover:underline"
              >
                <ExternalLink size={13} />
                Support APE ☕
              </a>
              <a
                href="https://discord.gg/X96trwgeCq"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-accent-blue hover:underline"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><path d="M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028 14.09 14.09 0 0 0 1.226-1.994.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z"/></svg>
                Join the Discord
              </a>
              <a
                href="https://instagram.com/aestheticphysiqueenthusiast"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 text-sm text-accent-blue hover:underline"
              >
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="2" width="20" height="20" rx="5" ry="5"/><path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"/><line x1="17.5" y1="6.5" x2="17.51" y2="6.5"/></svg>
                Instagram
              </a>
              <a
                href="mailto:narbehousellc@gmail.com"
                className="flex items-center gap-2 text-sm text-accent-blue hover:underline"
              >
                Contact / Licensing
              </a>
            </div>

            {/* Legal disclaimer */}
            <div className="space-y-2 pt-1 border-t border-border">
              <p className="text-[0.625rem] text-text-muted leading-relaxed">
                APE is a personal fitness and nutrition tracking tool. Nothing in this app constitutes medical advice, diagnosis, or treatment. Always consult a qualified healthcare professional before starting any diet, exercise, or supplementation program. AI-generated nutrition estimates and coaching suggestions are for informational purposes only.
              </p>
              <p className="text-[0.625rem] text-text-muted leading-relaxed">
                Source available under the APE Source Available License. Commercial use requires written permission from NARBE LLC.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Confirm Dialogs */}
      <Modal open={showImportConfirm} onClose={() => { setShowImportConfirm(false); setImportFile(null); }} title="Import Data">
        <div className="space-y-4">
          <p className="text-text-secondary text-sm">
            {importMode === 'merge'
              ? 'This will merge the imported data with your existing data. Duplicate entries will be updated.'
              : 'This will replace ALL existing data with the imported data. This cannot be undone.'}
          </p>
          <div className="flex gap-3">
            <button
              onClick={() => { setShowImportConfirm(false); setImportFile(null); }}
              className="btn-secondary flex-1"
            >
              Cancel
            </button>
            <button
              onClick={handleImportConfirm}
              className={`flex-1 font-semibold rounded-xl px-6 py-3 active:scale-95 transition-transform ${
                importMode === 'replace' ? 'bg-danger text-white' : 'btn-primary'
              }`}
            >
              {importMode === 'merge' ? 'Merge Data' : 'Replace All Data'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={showDeleteAccount} onClose={() => setShowDeleteAccount(false)} title="Delete Account & All Data">
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-danger/10 border border-danger/30 space-y-2">
            <p className="text-sm text-text-primary font-medium">This will permanently delete:</p>
            <ul className="text-xs text-text-secondary space-y-1 pl-4 list-disc">
              <li>Your profile and all settings</li>
              <li>All workout sessions and exercise history</li>
              <li>All food entries and nutrition logs</li>
              <li>All body measurements and check-ins</li>
              <li>All progress photos</li>
              <li>All programs (custom and enrolled)</li>
              <li>All coach/client connections and history</li>
              {googleSignedIn && <li className="font-medium text-danger">All data from your Google Drive (APE App folder, sync data, shared files)</li>}
            </ul>
            <p className="text-xs text-danger font-semibold">This action cannot be undone. All data on all devices will be erased.</p>
            <p className="text-xs text-text-muted">Backup files you saved yourself are yours and aren't touched.</p>
          </div>

          <label className="flex items-start gap-3 p-3 rounded-xl bg-surface-raised border border-border cursor-pointer">
            <input
              type="checkbox"
              checked={deleteConfirmChecked}
              onChange={(e) => setDeleteConfirmChecked(e.target.checked)}
              className="mt-0.5 accent-danger"
            />
            <span className="text-xs text-text-secondary">
              I understand that all my data will be permanently deleted from this device{googleSignedIn ? ' and Google Drive' : ''}, including all workouts, nutrition, progress photos, and coach connections. This cannot be recovered.
            </span>
          </label>

          <div className="flex gap-3">
            <button onClick={() => setShowDeleteAccount(false)} className="btn-secondary flex-1 text-sm">
              Cancel
            </button>
            <button
              data-sync-action
              onClick={handleDeleteEverything}
              disabled={!deleteConfirmChecked}
              className="flex-1 font-semibold rounded-xl px-6 py-3 active:scale-95 transition-transform bg-danger text-white text-sm disabled:opacity-30"
            >
              Delete Everything
            </button>
          </div>
        </div>
      </Modal>

      {/* Goal History entry editor */}
      <Modal
        open={editingHistoryEntry !== null}
        onClose={() => setEditingHistoryEntry(null)}
        title={editingHistoryEntry === 'new' ? 'Add Goal Period' : 'Edit Goal Period'}
      >
        <div className="space-y-3">
          <div>
            <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Start date</label>
            <input
              type="date"
              className="input-field text-sm py-2.5"
              value={historyFormDate}
              max={new Date().toISOString().split('T')[0]}
              onChange={(e) => setHistoryFormDate(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Calories (kcal)</label>
              <input
                type="number"
                inputMode="decimal"
                className="input-field text-sm py-2.5"
                value={historyFormCalories}
                onChange={(e) => setHistoryFormCalories(e.target.value)}
              />
            </div>
            <div>
              <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Protein (g)</label>
              <input
                type="number"
                inputMode="decimal"
                className="input-field text-sm py-2.5"
                value={historyFormProtein}
                onChange={(e) => { setHistoryFormProtein(e.target.value); recalcHistoryCaloriesFromMacros(e.target.value, historyFormCarbs, historyFormFat); }}
              />
            </div>
            <div>
              <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Carbs (g)</label>
              <input
                type="number"
                inputMode="decimal"
                className="input-field text-sm py-2.5"
                value={historyFormCarbs}
                onChange={(e) => { setHistoryFormCarbs(e.target.value); recalcHistoryCaloriesFromMacros(historyFormProtein, e.target.value, historyFormFat); }}
              />
            </div>
            <div>
              <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Fat (g)</label>
              <input
                type="number"
                inputMode="decimal"
                className="input-field text-sm py-2.5"
                value={historyFormFat}
                onChange={(e) => { setHistoryFormFat(e.target.value); recalcHistoryCaloriesFromMacros(historyFormProtein, historyFormCarbs, e.target.value); }}
              />
            </div>
          </div>
          <div>
            <label className="text-[0.625rem] text-text-muted font-semibold block mb-1">Goal (optional label)</label>
            <div className="flex gap-2">
              {(['lose', 'maintain', 'build'] as FitnessGoal[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setHistoryFormGoal(g === historyFormGoal ? '' : g)}
                  className={`flex-1 py-1.5 text-xs rounded-lg font-medium transition-colors ${
                    historyFormGoal === g ? 'bg-accent-blue text-white' : 'bg-surface-raised text-text-muted'
                  }`}
                >
                  {GOAL_LABELS[g]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 pt-1">
            {editingHistoryEntry !== 'new' && editingHistoryEntry && (
              <button
                onClick={() => deleteHistoryEntry(editingHistoryEntry.date)}
                className="p-2.5 rounded-xl bg-danger/10 text-danger"
                title="Delete this period"
              >
                <Trash2 size={16} />
              </button>
            )}
            <button onClick={() => setEditingHistoryEntry(null)} className="btn-secondary flex-1 text-sm">Cancel</button>
            <button onClick={saveHistoryEntry} className="btn-primary flex-1 text-sm">Save</button>
          </div>
        </div>
      </Modal>

      {/* Full-page coach client view */}
      {viewingClient && (
        <div className="fixed inset-0 z-[200] bg-bg overflow-y-auto">
          <ClientView
            data={viewingClient.data as never}
            fileId={viewingClient.fileId}
            onPushChanges={pushChangesToClient}
            onCheckClientResponse={checkForClientResponse}
            onAcknowledgeResponse={acknowledgeClientResponse}
            onRefresh={getClientData}
            onClose={() => setViewingClient(null)}
            coachEmail={googleUser?.email}
            coachPicture={googleUser?.picture}
            coachName={googleUser?.name}
            log={getLog()}
          />
        </div>
      )}
    </div>
  );
}
