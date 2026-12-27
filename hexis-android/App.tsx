
import { StatusBar as ExpoStatusBar } from 'expo-status-bar';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { EventType } from '@notifee/react-native';

import { ThemeProvider, useTheme, loadFonts } from './src/theme';

import {
  dbService,
  ScheduleBlock,
  shiftBlocksForward,
  Task,
} from './src/database';

import {
  ActiveTimer,
  BlockEditorRequest,
  DailyTimeline48,
  Onboarding,
  Settings,
} from './src/screens';

import { getSettings } from './src/services';
import { BlockType, TimerEngine } from './src/services/TimerEngine';

import {
  SessionData,
  TimerState,
} from './src/services/TimerTypes';

import {
  NativeTimerState,
  TimerState as NativeTimerStateType,
} from './src/services/NativeTimerState';

import {
  cancelNotification,
  initializeNotifications,
  registerNotificationEventHandler,
  showBreakNotification,
  showFocusNotification,
  updateBreakNotification,
  updateFocusNotification,
} from './src/services/NotificationService';

import {
  cancelBreakEndAlarm,
} from './src/services/AlarmScheduler';

import {
  checkAllPermissions,
  PermissionStatus,
  requestNotificationPermission,
} from './src/services/PermissionsService';

import { PermissionsPrompt } from './src/components/PermissionsPrompt';

import {
  BlockEditorSavePayload,
  BlockEditorSheet,
} from './src/components';

import { calculateLogicalDay } from './src/utils/logicalDay';

function formatSlotTimeLabel(slotIndex: number): string {
  const hour = (Math.floor(slotIndex / 2) + 3) % 24;
  const minute = slotIndex % 2 === 0 ? '00' : '30';

  return `${String(hour).padStart(2, '0')}:${minute} WIB`;
}

interface MainContentProps {
  timerEngine: TimerEngine;
  activeSession: SessionData | null;
  onSessionChange: (session: SessionData | null) => void;
  restoringTimer: boolean;
  restoredState: NativeTimerStateType | null;
  permissionStatus: PermissionStatus | null;
  showPermissionsPrompt: boolean;
  onRefreshPermissions: () => void;
  onDismissPermissions: () => void;
}

function MainContent({
  timerEngine,
  activeSession,
  onSessionChange,
  restoringTimer,
  restoredState,
  permissionStatus,
  showPermissionsPrompt,
  onRefreshPermissions,
  onDismissPermissions,
}: MainContentProps) {
  const { tokens } = useTheme();

  const [refreshKey, setRefreshKey] = useState(0);

  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    () => !getSettings().onboardingComplete,
  );

  const [settingsVisible, setSettingsVisible] = useState(false);

  const [editorRequest, setEditorRequest] =
    useState<BlockEditorRequest | null>(null);

  const [editorTasks, setEditorTasks] = useState<Task[]>([]);
  const [editorBlocks, setEditorBlocks] = useState<ScheduleBlock[]>([]);
  const [savingBlock, setSavingBlock] = useState(false);

  const lastNotifUpdateRef = useRef<number>(0);

  const triggerTimelineRefresh = useCallback(() => {
    setRefreshKey((prev) => prev + 1);
  }, []);

  const handleOpenBlockEditor = useCallback(
    async (request: BlockEditorRequest) => {
      const [tasks, dayBlocks] = await Promise.all([
        dbService.getTasks(),
        dbService.getBlocksByDay(request.logicalDay),
      ]);

      setEditorTasks(tasks);
      setEditorBlocks(dayBlocks);
      setEditorRequest(request);
    },
    [],
  );

  const closeEditor = useCallback(() => {
    setEditorRequest(null);
  }, []);

  const handleShiftForwardFromEditor = useCallback(
    async (logicalDay: string, shiftFromSlot: number) => {
      await shiftBlocksForward(logicalDay, shiftFromSlot, 1);

      const updatedBlocks = await dbService.getBlocksByDay(logicalDay);

      setEditorBlocks(updatedBlocks);
      triggerTimelineRefresh();
    },
    [triggerTimelineRefresh],
  );

  const handleSaveFromEditor = useCallback(
    async (payload: BlockEditorSavePayload) => {
      if (!editorRequest || savingBlock) {
        return;
      }

      setSavingBlock(true);

      try {
        let taskId = payload.taskId;

        if (!taskId) {
          const createdTask = await dbService.createTask(
            payload.taskTitle,
            'PENDING',
          );

          taskId = createdTask.id;
        }

        let targetBlock: ScheduleBlock;

        if (editorRequest.block) {
          await dbService.updateBlock(editorRequest.block.id, {
            task_id: taskId,
            block_type: payload.blockType,
            slot_index: payload.slotIndex,
            duration_ms: payload.durationMs,
          });

          targetBlock = {
            ...editorRequest.block,
            task_id: taskId,
            block_type: payload.blockType,
            slot_index: payload.slotIndex,
            duration_ms: payload.durationMs,
          };
        } else {
          targetBlock = await dbService.createBlock({
            task_id: taskId,
            block_type: payload.blockType,
            logical_day: payload.logicalDay,
            slot_index: payload.slotIndex,
            duration_ms: payload.durationMs,
          });
        }

        triggerTimelineRefresh();
        closeEditor();

        if (
          payload.startImmediately &&
          payload.blockType !== 'LIFE'
        ) {
          const session = await timerEngine.startFocus(
            targetBlock.id,
            payload.taskTitle,
            payload.blockType,
            targetBlock.logical_day,
            targetBlock.slot_index,
          );

          onSessionChange(session);
        }
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan jadwal.';

        Alert.alert('Error', message);
      } finally {
        setSavingBlock(false);
      }
    },
    [
      editorRequest,
      savingBlock,
      triggerTimelineRefresh,
      closeEditor,
      timerEngine,
      onSessionChange,
    ],
  );

  const handleDeleteBlock = useCallback(async () => {
    if (!editorRequest?.block) {
      return;
    }

    try {
      await dbService.deleteBlock(editorRequest.block.id);

      triggerTimelineRefresh();
      closeEditor();
    } catch (error) {
      console.error('[App] Failed to delete block:', error);

      Alert.alert(
        'Error',
        'Gagal menghapus blok jadwal.',
      );
    }
  }, [
    editorRequest,
    triggerTimelineRefresh,
    closeEditor,
  ]);

  const handleToggleTaskStatus = useCallback(
    async (block: ScheduleBlock) => {
      if (!block.task_id) {
        return;
      }

      try {
        const task = await dbService.getTaskById(block.task_id);

        if (!task) {
          return;
        }

        const nextStatus =
          task.status === 'DONE' ? 'PENDING' : 'DONE';

        await dbService.updateTask(task.id, {
          status: nextStatus,
        });

        triggerTimelineRefresh();
      } catch (error) {
        console.error(
          '[App] Failed to toggle task status:',
          error,
        );
      }
    },
    [triggerTimelineRefresh],
  );

  /**
   * Update only silent progress notifications.
   *
   * The alarm chime is now handled by native AlarmReceiver.
   */
  const handleTimerTick = useCallback(
    (remainingMs: number) => {
      if (!activeSession) {
        return;
      }

      const now = Date.now();

      // Prevent excessive notification updates.
      if (now - lastNotifUpdateRef.current < 5000) {
        return;
      }

      lastNotifUpdateRef.current = now;

      if (activeSession.state === TimerState.RUNNING_FOCUS) {
        void updateFocusNotification(
          activeSession.sessionId,
          activeSession.taskTitle,
          remainingMs,
          activeSession.focusDurationMs,
        );
      } else if (
        activeSession.state === TimerState.RUNNING_BREAK
      ) {
        void updateBreakNotification(
          activeSession.sessionId,
          remainingMs,
          activeSession.breakDurationMs,
        );
      }
    },
    [activeSession],
  );

  const handleNavigateBackFromTimer = useCallback(() => {
    const current = timerEngine.getCurrentSession();

    if (
      !current ||
      current.state === TimerState.IDLE ||
      current.state === TimerState.INTERRUPTED
    ) {
      onSessionChange(null);
      triggerTimelineRefresh();
    }
  }, [
    timerEngine,
    onSessionChange,
    triggerTimelineRefresh,
  ]);

  const isTimerActive =
    activeSession !== null &&
    (
      activeSession.state === TimerState.RUNNING_FOCUS ||
      activeSession.state === TimerState.RUNNING_BREAK
    );

  if (showOnboarding) {
    return (
      <Onboarding
        onComplete={() => {
          setShowOnboarding(false);
          triggerTimelineRefresh();
        }}
      />
    );
  }

  return (
    <View
      style={[
        styles.safeArea,
        {
          backgroundColor: tokens.colors.background,
          paddingTop:
            Platform.OS === 'android'
              ? (StatusBar.currentHeight ?? 24) + 8
              : 0,
          paddingBottom:
            Platform.OS === 'android' ? 24 : 0,
        },
      ]}
    >
      {restoringTimer && restoredState && (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: tokens.colors.surface,
              borderColor: tokens.colors.accentFocus,
            },
          ]}
        >
          <Text
            style={{
              color: tokens.colors.accentFocus,
              fontFamily: tokens.typography.body.fontFamily,
              fontSize: tokens.typography.caption.fontSize,
              fontWeight: '600',
            }}
          >
            Timer dipulihkan: {restoredState.taskTitle} (
            {restoredState.state})
          </Text>
        </View>
      )}

      {showPermissionsPrompt &&
        permissionStatus &&
        !permissionStatus.allGranted && (
          <View style={styles.permissionWrapper}>
            <PermissionsPrompt
              status={permissionStatus}
              onRefresh={onRefreshPermissions}
              onDismiss={onDismissPermissions}
            />
          </View>
        )}

      {isTimerActive ? (
        <ActiveTimer
          key={`${activeSession.sessionId}-${activeSession.state}`}
          timerEngine={timerEngine}
          initialSession={activeSession}
          onNavigateBack={handleNavigateBackFromTimer}
          onTick={handleTimerTick}
        />
      ) : (
        <DailyTimeline48
          initialLogicalDay={calculateLogicalDay()}
          refreshKey={refreshKey}
          onOpenBlockEditor={(request) => {
            void handleOpenBlockEditor(request);
          }}
          onLongPressBlock={(block) => {
            void handleToggleTaskStatus(block);
          }}
          onOpenSettings={() => setSettingsVisible(true)}
        />
      )}

      <Modal
        visible={settingsVisible}
        animationType="slide"
        onRequestClose={() => setSettingsVisible(false)}
      >
        {settingsVisible && (
          <Settings
            onClose={() => setSettingsVisible(false)}
            onDataCleared={triggerTimelineRefresh}
          />
        )}
      </Modal>

      <BlockEditorSheet
        visible={editorRequest !== null}
        request={editorRequest}
        existingTasks={editorTasks}
        existingBlocks={editorBlocks}
        saving={savingBlock}
        onClose={closeEditor}
        onSave={(payload) => {
          void handleSaveFromEditor(payload);
        }}
        onDelete={() => {
          void handleDeleteBlock();
        }}
        onShiftForward={handleShiftForwardFromEditor}
      />

      <ExpoStatusBar style="dark" />
    </View>
  );
}

export default function App() {
  const [appReady, setAppReady] = useState(false);

  const [activeSession, setActiveSession] =
    useState<SessionData | null>(null);

  const [restoringTimer, setRestoringTimer] = useState(false);

  const [restoredState, setRestoredState] =
    useState<NativeTimerStateType | null>(null);

  const [permissionStatus, setPermissionStatus] =
    useState<PermissionStatus | null>(null);

  const [promptDismissed, setPromptDismissed] = useState(false);

  const timerEngineRef = useRef<TimerEngine | null>(null);

  if (!timerEngineRef.current) {
    timerEngineRef.current = new TimerEngine({
      /**
       * IMPORTANT:
       * Do not play any chime here.
       *
       * Native AlarmReceiver is the single source of alarm audio.
       */

      onStateChange: (session: SessionData) => {
        setActiveSession(session);

        if (session.state === TimerState.RUNNING_FOCUS) {
          // Silent Focus progress notification.
          void showFocusNotification(
            session.sessionId,
            session.taskTitle,
            session.focusDurationMs,
          ).catch((error) => {
            console.error(
              '[App] Failed to show Focus notification:',
              error,
            );
          });
        } else if (
          session.state === TimerState.RUNNING_BREAK
        ) {
          void (async () => {
            // Remove only the previous Focus progress notification.
            await cancelNotification('focus');

            // Display silent Break progress notification.
            await showBreakNotification(
              session.sessionId,
              session.breakDurationMs,
            );
          })().catch((error) => {
            console.error(
              '[App] Failed to show Break notification:',
              error,
            );
          });
        } else if (session.state === TimerState.IDLE) {
          // Remove progress notifications only.
          // Never cancel the native alarm notification here.
          void Promise.all([
            cancelNotification('focus'),
            cancelNotification('break'),
          ]).catch((error) => {
            console.error(
              '[App] Failed to clean up progress notifications:',
              error,
            );
          });
        } else if (
          session.state === TimerState.INTERRUPTED
        ) {
          void Promise.all([
            cancelNotification('focus'),
            cancelNotification('break'),
          ]).catch((error) => {
            console.error(
              '[App] Failed to clean up interrupted session notifications:',
              error,
            );
          });
        }
      },

      onError: (error) => {
        console.error('[TimerEngine] Error:', error);
      },
    });
  }

  const timerEngine = timerEngineRef.current;

  const refreshPermissions = useCallback(async () => {
    try {
      const status = await checkAllPermissions();

      setPermissionStatus(status);
    } catch (error) {
      console.error(
        '[App] Failed to check permissions:',
        error,
      );
    }
  }, []);

  /**
   * Handle timer alarm notification tap.
   *
   * Native AlarmReceiver has already:
   * - Displayed the alarm notification.
   * - Played the alarm chime through Android notification channel.
   * - Updated native timer state.
   *
   * This handler only reconciles JavaScript and SQLite state.
   */
  const handleTimerAlarm = useCallback(
    async (url: string) => {
      if (Platform.OS !== 'android') {
        return;
      }

      try {
        const alarmMatch = url.match(/[?&]alarmId=([^&]+)/);

        const alarmId = alarmMatch
          ? decodeURIComponent(alarmMatch[1])
          : null;

        const triggerMatch = url.match(
          /[?&]triggerAtMs=(\d+)/,
        );

        const triggerAtMs = triggerMatch
          ? Number(triggerMatch[1])
          : undefined;

        if (!alarmId) {
          console.error(
            '[App] No alarmId in timer-alarm URL:',
            url,
          );
          return;
        }

        const isFocusAlarm =
          alarmId.startsWith('focus_end_');

        const isBreakAlarm =
          alarmId.startsWith('break_end_');

        if (!isFocusAlarm && !isBreakAlarm) {
          console.warn(
            '[App] Ignoring unknown timer alarm:',
            alarmId,
          );
          return;
        }

        const alarmSessionId = isFocusAlarm
          ? alarmId.removePrefix?.('focus_end_')
          : alarmId.removePrefix?.('break_end_');

        /*
         * String.removePrefix does not exist in JavaScript.
         * Extract the session ID using standard string operations.
         */
        const resolvedAlarmSessionId = isFocusAlarm
          ? alarmId.slice('focus_end_'.length)
          : alarmId.slice('break_end_'.length);

        console.log(
          '[App] Timer alarm notification opened:',
          {
            alarmId,
            triggerAtMs,
          },
        );

        const current = timerEngine.getCurrentSession();

        if (!current) {
          console.warn(
            '[App] No MMKV timer session exists for alarm:',
            alarmId,
          );
          return;
        }

        // A stale alarm must never transition a newer session.
        if (current.sessionId !== resolvedAlarmSessionId) {
          console.warn(
            '[App] Ignoring stale alarm notification:',
            {
              alarmSessionId: resolvedAlarmSessionId,
              currentSessionId: current.sessionId,
            },
          );
          return;
        }

        const nativeState =
          await NativeTimerState.loadTimerState();

        if (
          nativeState &&
          nativeState.sessionId === current.sessionId
        ) {
          /*
           * Native receiver may already have completed one or both
           * transitions while the JavaScript runtime was inactive.
           */
          await timerEngine.reconcileNativeState(nativeState);
        } else {
          /*
           * Fallback for a missing native mirror.
           * Use the alarm's original timestamp.
           */
          const latest = timerEngine.getCurrentSession();

          if (
            isFocusAlarm &&
            latest?.state === TimerState.RUNNING_FOCUS
          ) {
            await timerEngine.transitionToBreak(
              triggerAtMs,
            );
          } else if (
            isBreakAlarm &&
            latest?.state === TimerState.RUNNING_BREAK
          ) {
            timerEngine.transitionToIdle(
              triggerAtMs,
            );
          }
        }

        const updated = timerEngine.getCurrentSession();

        if (
          updated &&
          (
            updated.state === TimerState.RUNNING_FOCUS ||
            updated.state === TimerState.RUNNING_BREAK
          )
        ) {
          setActiveSession(updated);
        } else {
          setActiveSession(null);
        }
      } catch (error) {
        console.error(
          '[App] Failed to handle timer alarm:',
          error,
        );
      }
    },
    [timerEngine],
  );

  /**
   * Restore timer state after boot or application restoration.
   */
  const handleTimerRestoration = useCallback(async () => {
    if (Platform.OS !== 'android') {
      return;
    }

    setRestoringTimer(true);

    try {
      const nativeState =
        await NativeTimerState.loadTimerState();

      if (!nativeState) {
        const existing = timerEngine.getCurrentSession();

        if (
          existing &&
          (
            existing.state === TimerState.RUNNING_FOCUS ||
            existing.state === TimerState.RUNNING_BREAK
          )
        ) {
          setActiveSession(existing);
        } else {
          setActiveSession(null);
        }

        return;
      }

      setRestoredState(nativeState);

      let restoredSession = timerEngine.getCurrentSession();

      if (dbService.isInitialized()) {
        restoredSession =
          await timerEngine.reconcileNativeState(nativeState);
      } else {
        console.warn(
          '[App] Database is not initialized; skipping timer reconciliation.',
        );
      }

      // Refresh the session after possible state transitions.
      const currentSession =
        restoredSession ?? timerEngine.getCurrentSession();

      if (
        currentSession &&
        (
          currentSession.state === TimerState.RUNNING_FOCUS ||
          currentSession.state === TimerState.RUNNING_BREAK
        )
      ) {
        setActiveSession(currentSession);
      } else {
        setActiveSession(null);
      }

      if (currentSession?.state === TimerState.IDLE) {
        timerEngine.restoreGraceWatchdog();
      }

      console.log(
        '[App] Timer restoration completed:',
        currentSession?.state ?? 'NO_ACTIVE_SESSION',
      );
    } catch (error) {
      console.error(
        '[App] Timer restoration failed:',
        error,
      );
    } finally {
      setTimeout(() => {
        setRestoringTimer(false);
      }, 5000);
    }
  }, [timerEngine]);

  /**
   * Bootstrap fonts, SQLite, notifications and timer recovery.
   *
   * Database is initialized before replaying missed timer events,
   * ensuring the SQLite outbox can receive transition records.
   */
  useEffect(() => {
    let mounted = true;

    async function bootstrap() {
      try {
        try {
          await loadFonts();
        } catch (error) {
          console.error(
            '[App] Font loading error:',
            error,
          );
        }

        try {
          await dbService.initialize();

          console.log(
            '[App] SQLite database initialized',
          );
        } catch (error) {
          console.error(
            '[App] Database initialization failed:',
            error,
          );
        }

        try {
          await initializeNotifications();
          await requestNotificationPermission();
          await refreshPermissions();
        } catch (error) {
          console.error(
            '[App] Notification setup failed:',
            error,
          );
        }

        /*
         * Reconcile native state only after SQLite is ready.
         * This preserves missed TIMER_FOCUS_END and TIMER_BREAK_END events.
         */
        if (
          Platform.OS === 'android' &&
          dbService.isInitialized()
        ) {
          try {
            const nativeState =
              await NativeTimerState.loadTimerState();

            if (nativeState) {
              setRestoredState(nativeState);

              await timerEngine.reconcileNativeState(
                nativeState,
              );
            }
          } catch (error) {
            console.error(
              '[App] Startup timer reconciliation failed:',
              error,
            );
          }
        }

        const existingSession =
          timerEngine.getCurrentSession();

        if (
          existingSession &&
          (
            existingSession.state === TimerState.RUNNING_FOCUS ||
            existingSession.state === TimerState.RUNNING_BREAK
          )
        ) {
          setActiveSession(existingSession);
        } else {
          setActiveSession(null);
        }

        if (
          existingSession?.state === TimerState.IDLE
        ) {
          console.log(
            '[App] Restoring grace watchdog for IDLE session',
          );

          timerEngine.restoreGraceWatchdog();
        }
      } catch (error) {
        console.error(
          '[App] Bootstrap failed:',
          error,
        );
      } finally {
        if (mounted) {
          setAppReady(true);
        }
      }
    }

    void bootstrap();

    return () => {
      mounted = false;
    };
  }, [refreshPermissions, timerEngine]);

  /**
   * Reconcile timer state when returning from background.
   *
   * A native alarm may have fired while React Native was suspended.
   */
  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (nextState) => {
        if (nextState !== 'active') {
          return;
        }

        void refreshPermissions();

        if (!dbService.isInitialized()) {
          return;
        }

        void (async () => {
          try {
            if (Platform.OS === 'android') {
              const nativeState =
                await NativeTimerState.loadTimerState();

              if (nativeState) {
                await timerEngine.reconcileNativeState(
                  nativeState,
                );
              }
            }

            const current =
              timerEngine.getCurrentSession();

            if (
              current &&
              (
                current.state === TimerState.RUNNING_FOCUS ||
                current.state === TimerState.RUNNING_BREAK
              )
            ) {
              setActiveSession(current);
            } else {
              setActiveSession(null);
            }

            if (current?.state === TimerState.IDLE) {
              timerEngine.restoreGraceWatchdog();
            }
          } catch (error) {
            console.error(
              '[App] Foreground timer reconciliation failed:',
              error,
            );
          }
        })();
      },
    );

    return () => {
      subscription.remove();
    };
  }, [refreshPermissions, timerEngine]);

  /**
   * Register foreground notification actions.
   *
   * These actions belong to the silent progress notifications.
   */
  useEffect(() => {
    const unsubscribe = registerNotificationEventHandler(
      (_type: EventType, detail: any) => {
        if (detail?.pressAction?.id === 'cancel') {
          void timerEngine.cancel()
            .then(() => {
              setActiveSession(null);
            })
            .catch((error) => {
              console.error(
                '[App] Failed to cancel timer:',
                error,
              );
            });
        } else if (
          detail?.pressAction?.id === 'skip_break'
        ) {
          const current = timerEngine.getCurrentSession();

          if (
            !current ||
            current.state !== TimerState.RUNNING_BREAK
          ) {
            return;
          }

          void (async () => {
            try {
              // Cancel the pending native Break alarm first.
              await cancelBreakEndAlarm(
                current.sessionId,
              );
            } catch (error) {
              console.warn(
                '[App] Failed to cancel Break alarm during skip:',
                error,
              );
            }

            const latest =
              timerEngine.getCurrentSession();

            if (
              latest?.sessionId !== current.sessionId ||
              latest.state !== TimerState.RUNNING_BREAK
            ) {
              return;
            }

            const updated =
              timerEngine.transitionToIdle(Date.now());

            setActiveSession(updated);
          })();
        }
      },
    );

    return () => {
      unsubscribe();
    };
  }, [timerEngine]);

  /**
   * Handle boot and timer alarm deep links.
   *
   * Wait until appReady so database initialization and timer recovery
   * have finished before replaying any timer events.
   */
  useEffect(() => {
    if (!appReady) {
      return;
    }

    let mounted = true;

    // Avoid handling the same URL twice in this component lifecycle.
    const handledUrls = new Set<string>();

    const processDeepLink = async (url: string) => {
      if (!mounted || handledUrls.has(url)) {
        return;
      }

      handledUrls.add(url);

      try {
        if (url.includes('restore-timer')) {
          await handleTimerRestoration();
        } else if (url.includes('timer-alarm')) {
          await handleTimerAlarm(url);
        }
      } catch (error) {
        console.error(
          '[App] Deep link handling failed:',
          error,
        );
      }
    };

    async function handleInitialURL() {
      try {
        const initialUrl = await Linking.getInitialURL();

        if (initialUrl) {
          await processDeepLink(initialUrl);
        }
      } catch (error) {
        console.error(
          '[App] Error checking initial URL:',
          error,
        );
      }
    }

    void handleInitialURL();

    const subscription = Linking.addEventListener(
      'url',
      (event) => {
        void processDeepLink(event.url);
      },
    );

    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [
    appReady,
    handleTimerAlarm,
    handleTimerRestoration,
  ]);

  if (!appReady) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator
          size="large"
          color="#E8A87C"
        />
      </View>
    );
  }

  return (
    <ThemeProvider>
      <MainContent
        timerEngine={timerEngine}
        activeSession={activeSession}
        onSessionChange={setActiveSession}
        restoringTimer={restoringTimer}
        restoredState={restoredState}
        permissionStatus={permissionStatus}
        showPermissionsPrompt={!promptDismissed}
        onRefreshPermissions={() => {
          void refreshPermissions();
        }}
        onDismissPermissions={() => {
          setPromptDismissed(true);
        }}
      />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },

  loadingContainer: {
    flex: 1,
    backgroundColor: '#FAF8F5',
    alignItems: 'center',
    justifyContent: 'center',
  },

  banner: {
    marginHorizontal: 16,
    marginTop: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
  },

  permissionWrapper: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'flex-end',
  },

  modalCard: {
    padding: 20,
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
  },

  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 14,
  },

  presetRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },

  presetButton: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: 'center',
  },

  primaryAction: {
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 10,
  },

  primaryActionText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 15,
  },

  secondaryRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 16,
  },

  secondaryAction: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },

  footerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 4,
  },

  deleteText: {
    color: '#D32F2F',
    fontWeight: '600',
    fontSize: 14,
  },
});
