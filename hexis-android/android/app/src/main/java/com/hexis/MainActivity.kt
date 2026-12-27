package com.hexis

import android.content.Intent
import android.os.Build
import android.os.Bundle

import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

import expo.modules.ReactActivityDelegateWrapper

class MainActivity : ReactActivity() {
  
  companion object {
    const val ACTION_TIMER_ALARM_TRIGGERED = "com.hexis.TIMER_ALARM_TRIGGERED"
  }
  
  override fun onCreate(savedInstanceState: Bundle?) {
    // Set the theme to AppTheme BEFORE onCreate to support
    // coloring the background, status bar, and navigation bar.
    // This is required for expo-splash-screen.
    setTheme(R.style.AppTheme);

    // Handle special intents
    handleSpecialIntents(intent)

    super.onCreate(null)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    
    // Handle special intents when activity is already running
    handleSpecialIntents(intent)
  }

  /**
   * Process special intents from system receivers.
   * 
   * Converts native intents to deep links that React Native can handle via Linking API.
   */
  private fun handleSpecialIntents(intent: Intent?) {
    if (intent == null) return
    
    when (intent.action) {
      BootCompletedReceiver.ACTION_RESTORE_TIMER -> {
        handleRestoreTimerIntent(intent)
      }
      ACTION_TIMER_ALARM_TRIGGERED -> {
        handleTimerAlarmIntent(intent)
      }
    }
  }

  /**
   * Process RESTORE_TIMER intent from BootCompletedReceiver.
   * 
   * When the device boots and an active timer session exists,
   * BootCompletedReceiver launches this activity with RESTORE_TIMER action.
   * We convert this to a deep link that React Native can handle via Linking API.
   */
  private fun handleRestoreTimerIntent(intent: Intent) {
    val sessionId = intent.getStringExtra("sessionId")
    val state = intent.getStringExtra("state")
    
    android.util.Log.d("MainActivity", "Handling RESTORE_TIMER intent: sessionId=$sessionId, state=$state")
    
    // Convert to deep link format for React Native Linking API
    val deepLink = "hexis://restore-timer?sessionId=$sessionId&state=$state"
    
    // Store as data URI for React Native to consume
    intent.data = android.net.Uri.parse(deepLink)
  }
  
  /**
   * Process TIMER_ALARM_TRIGGERED intent from AlarmReceiver.
   * 
   * When an AlarmManager alarm fires (focus end or break end), AlarmReceiver
   * launches this activity with TIMER_ALARM_TRIGGERED action.
   * We convert this to a deep link for React Native to handle the timer transition.
   */
  private fun handleTimerAlarmIntent(intent: Intent) {
      val alarmId = intent.getStringExtra(AlarmReceiver.EXTRA_ALARM_ID)

      if (alarmId.isNullOrBlank()) {
          android.util.Log.e(
              "MainActivity",
              "Missing alarm ID in timer alarm intent"
          )
          return
      }

      val triggerAtMs = intent.getLongExtra(
          AlarmReceiver.EXTRA_TRIGGER_AT_MS,
          0L
      )

      android.util.Log.d(
          "MainActivity",
          "Handling TIMER_ALARM_TRIGGERED: " +
              "alarmId=$alarmId, triggerAtMs=$triggerAtMs"
      )

      val deepLink =
          "hexis://timer-alarm?alarmId=" +
              "${android.net.Uri.encode(alarmId)}" +
              "&triggerAtMs=$triggerAtMs"

      intent.data = android.net.Uri.parse(deepLink)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "main"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate {
    return ReactActivityDelegateWrapper(
          this,
          BuildConfig.IS_NEW_ARCHITECTURE_ENABLED,
          object : DefaultReactActivityDelegate(
              this,
              mainComponentName,
              fabricEnabled
          ){})
  }

  /**
    * Align the back button behavior with Android S
    * where moving root activities to background instead of finishing activities.
    * @see <a href="https://developer.android.com/reference/android/app/Activity#onBackPressed()">onBackPressed</a>
    */
  override fun invokeDefaultOnBackPressed() {
      if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.R) {
          if (!moveTaskToBack(false)) {
              // For non-root activities, use the default implementation to finish them.
              super.invokeDefaultOnBackPressed()
          }
          return
      }

      // Use the default back button implementation on Android S
      // because it's doing more than [Activity.moveTaskToBack] in fact.
      super.invokeDefaultOnBackPressed()
  }
}
