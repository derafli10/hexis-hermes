/**
 * NotificationService Usage Examples
 * 
 * Demonstrates how to integrate NotificationService with TimerEngine
 * and other app components.
 */

import {
  initializeNotifications,
  requestNotificationPermission,
  showFocusNotification,
  showBreakNotification,
  showCompletionNotification,
  updateFocusNotification,
  updateBreakNotification,
  cancelNotification,
  registerNotificationEventHandler,
} from './NotificationService';
import { EventType } from '@notifee/react-native';

/**
 * Example 1: App Initialization
 * 
 * Initialize notifications when the app starts.
 * Should be called in App.tsx useEffect.
 */
export async function initializeNotificationsExample() {
  try {
    // Create notification channel
    await initializeNotifications();
    
    // Request permission (Android 13+)
    const hasPermission = await requestNotificationPermission();
    
    if (!hasPermission) {
      console.warn('Notification permission denied');
      // Show UI prompt to user explaining why permissions are needed
    }
    
    console.log('Notifications initialized successfully');
  } catch (error) {
    console.error('Failed to initialize notifications:', error);
  }
}

/**
 * Example 2: TimerEngine Integration - Focus Period
 * 
 * Show focus notification when timer transitions to RUNNING_FOCUS.
 * Update the notification every second with countdown.
 */
export async function timerEngineStartFocusExample() {
  const sessionId = 'session-123';
  const taskTitle = 'Deep Work on React Native';
  const focusDurationMs = 23 * 60 * 1000; // 23 minutes
  const startTimeMs = Date.now();
  
  // Show initial focus notification
  await showFocusNotification(sessionId, taskTitle, focusDurationMs);
  
  // Update notification every second
  const intervalId = setInterval(async () => {
    const elapsedMs = Date.now() - startTimeMs;
    const remainingMs = Math.max(0, focusDurationMs - elapsedMs);
    
    if (remainingMs === 0) {
      clearInterval(intervalId);
      // Transition to break
      await timerEngineStartBreakExample();
    } else {
      await updateFocusNotification(
        sessionId,
        taskTitle,
        remainingMs,
        focusDurationMs
      );
    }
  }, 1000);
  
  return intervalId; // Return so caller can clear interval if needed
}

/**
 * Example 3: TimerEngine Integration - Break Period
 * 
 * Show break notification when timer transitions to RUNNING_BREAK.
 */
export async function timerEngineStartBreakExample() {
  const sessionId = 'session-123';
  const breakDurationMs = 7 * 60 * 1000; // 7 minutes
  const startTimeMs = Date.now();
  
  // Cancel focus notification
  await cancelNotification('focus');
  
  // Show break notification
  await showBreakNotification(sessionId, breakDurationMs);
  
  // Update notification every second
  const intervalId = setInterval(async () => {
    const elapsedMs = Date.now() - startTimeMs;
    const remainingMs = Math.max(0, breakDurationMs - elapsedMs);
    
    if (remainingMs === 0) {
      clearInterval(intervalId);
      // Transition to completion
      await timerEngineCompleteExample();
    } else {
      await updateBreakNotification(sessionId, remainingMs, breakDurationMs);
    }
  }, 1000);
  
  return intervalId;
}

/**
 * Example 4: TimerEngine Integration - Completion
 * 
 * Show completion notification when timer reaches IDLE state.
 */
export async function timerEngineCompleteExample() {
  const sessionId = 'session-123';
  const taskTitle = 'Deep Work on React Native';
  
  // Cancel any active notifications
  await cancelNotification('break');
  
  // Show completion notification (auto-dismisses after 10 seconds)
  await showCompletionNotification(sessionId, taskTitle);
}

/**
 * Example 5: TimerEngine Integration - Cancel
 * 
 * Handle user cancelling timer from UI or notification.
 */
export async function timerEngineCancelExample(
  currentState: 'RUNNING_FOCUS' | 'RUNNING_BREAK'
) {
  if (currentState === 'RUNNING_FOCUS') {
    await cancelNotification('focus');
  } else if (currentState === 'RUNNING_BREAK') {
    await cancelNotification('break');
  }
  
  // Update timer state to INTERRUPTED
  console.log('Timer cancelled, state transitioned to INTERRUPTED');
}

/**
 * Example 6: Handle Notification Actions
 * 
 * Register handler for notification button presses.
 * Should be called in App.tsx useEffect.
 */
export function registerNotificationHandlerExample() {
  const unsubscribe = registerNotificationEventHandler((type: EventType, detail: any) => {
    console.log('Notification event:', type, detail);
    
    // Handle "Cancel" button press
    if (detail.pressAction?.id === 'cancel') {
      const sessionId = detail.notification?.data?.sessionId;
      console.log('User cancelled timer from notification:', sessionId);
      
      // Call TimerEngine.cancel()
      // timerEngine.cancel();
    }
    
    // Handle "Skip Break" button press
    else if (detail.pressAction?.id === 'skip_break') {
      const sessionId = detail.notification?.data?.sessionId;
      console.log('User skipped break from notification:', sessionId);
      
      // Call TimerEngine.skipBreak() or transition to next session
      // timerEngine.skipBreak();
    }
  });
  
  // Return unsubscribe function for cleanup
  return unsubscribe;
}

/**
 * Example 7: Lock-In Timer (23/7 cycle)
 * 
 * Complete example for Lock-In block with notifications.
 */
export async function lockInTimerExample() {
  const sessionId = 'lock-in-session';
  const taskTitle = 'Focus: Code Review';
  const focusDurationMs = 23 * 60 * 1000; // 23 minutes
  const breakDurationMs = 7 * 60 * 1000; // 7 minutes
  
  console.log('Starting Lock-In timer (23/7 cycle)');
  
  // Phase 1: Focus period
  await showFocusNotification(sessionId, taskTitle, focusDurationMs);
  console.log('Focus period started - 23 minutes');
  
  // Simulate focus period completion (in real app, use actual timer)
  await new Promise(resolve => setTimeout(resolve, focusDurationMs));
  
  // Phase 2: Break period
  await cancelNotification('focus');
  await showBreakNotification(sessionId, breakDurationMs);
  console.log('Break period started - 7 minutes');
  
  // Simulate break period completion
  await new Promise(resolve => setTimeout(resolve, breakDurationMs));
  
  // Phase 3: Completion
  await cancelNotification('break');
  await showCompletionNotification(sessionId, taskTitle);
  console.log('Lock-In cycle complete!');
}

/**
 * Example 8: Deep-Lab Timer (50/10 cycle)
 * 
 * Complete example for Deep-Lab block with notifications.
 */
export async function deepLabTimerExample() {
  const sessionId = 'deep-lab-session';
  const taskTitle = 'Deep Work: Algorithm Design';
  const focusDurationMs = 50 * 60 * 1000; // 50 minutes
  const breakDurationMs = 10 * 60 * 1000; // 10 minutes
  
  console.log('Starting Deep-Lab timer (50/10 cycle)');
  
  // Phase 1: Extended focus period
  await showFocusNotification(sessionId, taskTitle, focusDurationMs);
  console.log('Extended focus period started - 50 minutes');
  
  // Simulate focus period completion
  await new Promise(resolve => setTimeout(resolve, focusDurationMs));
  
  // Phase 2: Extended break period
  await cancelNotification('focus');
  await showBreakNotification(sessionId, breakDurationMs);
  console.log('Extended break period started - 10 minutes');
  
  // Simulate break period completion
  await new Promise(resolve => setTimeout(resolve, breakDurationMs));
  
  // Phase 3: Completion
  await cancelNotification('break');
  await showCompletionNotification(sessionId, taskTitle);
  console.log('Deep-Lab cycle complete!');
}

/**
 * Example 9: Notification State Management
 * 
 * Track which notification is currently active.
 */
export class NotificationStateManager {
  private activeNotification: 'focus' | 'break' | 'completion' | null = null;
  private updateInterval: ReturnType<typeof setInterval> | null = null;
  
  async showFocus(sessionId: string, taskTitle: string, durationMs: number) {
    await this.clearActive();
    await showFocusNotification(sessionId, taskTitle, durationMs);
    this.activeNotification = 'focus';
  }
  
  async showBreak(sessionId: string, durationMs: number) {
    await this.clearActive();
    await showBreakNotification(sessionId, durationMs);
    this.activeNotification = 'break';
  }
  
  async showCompletion(sessionId: string, taskTitle: string) {
    await this.clearActive();
    await showCompletionNotification(sessionId, taskTitle);
    this.activeNotification = 'completion';
  }
  
  async clearActive() {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
    
    if (this.activeNotification) {
      await cancelNotification(this.activeNotification);
      this.activeNotification = null;
    }
  }
  
  startUpdateLoop(
    type: 'focus' | 'break',
    sessionId: string,
    taskTitle: string,
    durationMs: number,
    onComplete: () => void
  ) {
    const startTimeMs = Date.now();
    
    this.updateInterval = setInterval(async () => {
      const elapsedMs = Date.now() - startTimeMs;
      const remainingMs = Math.max(0, durationMs - elapsedMs);
      
      if (remainingMs === 0) {
        this.stopUpdateLoop();
        onComplete();
      } else {
        if (type === 'focus') {
          await updateFocusNotification(sessionId, taskTitle, remainingMs, durationMs);
        } else {
          await updateBreakNotification(sessionId, remainingMs, durationMs);
        }
      }
    }, 1000);
  }
  
  stopUpdateLoop() {
    if (this.updateInterval) {
      clearInterval(this.updateInterval);
      this.updateInterval = null;
    }
  }
}

/**
 * Example 10: Error Handling
 * 
 * Handle notification errors gracefully.
 */
export async function notificationErrorHandlingExample() {
  try {
    await showFocusNotification('session-1', 'Task', 1000);
  } catch (error) {
    console.error('Failed to show focus notification:', error);
    
    // Fallback: continue timer without notification
    // The timer should still work even if notifications fail
    console.log('Continuing timer without notification');
  }
}
