package com.hexis

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * AlarmManagerModule provides exact alarm scheduling for timer transitions.
 * 
 * Uses setExactAndAllowWhileIdle to ensure alarms fire even during Doze mode.
 * On Android 12+, checks for SCHEDULE_EXACT_ALARM permission before scheduling.
 * 
 * Requirements: FR-5 (Timer Hardening), FR-20 (Alarm Audio)
 * Design: Native Integration §11.4 (AlarmManager Integration)
 */
class AlarmManagerModule(reactContext: ReactApplicationContext) : 
    ReactContextBaseJavaModule(reactContext) {
    
    companion object {
        private const val TAG = "AlarmManagerModule"
    }
    
    override fun getName(): String {
        return "AlarmManagerModule"
    }
    
    /**
     * Schedules an exact alarm that fires even during Doze mode.
     * 
     * @param alarmId Unique identifier for the alarm (e.g., "focus_end_session123")
     * @param triggerAtMs Unix timestamp in milliseconds when alarm should fire
     * @param promise Promise that resolves to true on success, rejects on error
     */
    @ReactMethod
    fun scheduleExactAlarm(
        alarmId: String,
        triggerAtMs: Double,
        promise: Promise
    ) {
        try {
            val alarmManager = reactApplicationContext
                .getSystemService(Context.ALARM_SERVICE) as AlarmManager
            
            // Create intent for AlarmReceiver
            val intent = Intent(reactApplicationContext, AlarmReceiver::class.java).apply {
                action = AlarmReceiver.ACTION_TIMER_ALARM
                putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId)
                putExtra(AlarmReceiver.EXTRA_TRIGGER_AT_MS, triggerAtMs.toLong())
            }
            
            // Create PendingIntent with unique request code from alarmId hash
            val pendingIntent = PendingIntent.getBroadcast(
                reactApplicationContext,
                alarmId.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // Android 12+ requires exact alarm permission
                if (alarmManager.canScheduleExactAlarms()) {
                    alarmManager.setExactAndAllowWhileIdle(
                        AlarmManager.RTC_WAKEUP,
                        triggerAtMs.toLong(),
                        pendingIntent
                    )
                    Log.d(TAG, "Scheduled exact alarm: id=$alarmId, triggerAt=$triggerAtMs")
                    promise.resolve(true)
                } else {
                    Log.w(TAG, "Cannot schedule exact alarms: permission not granted")
                    promise.reject(
                        "PERMISSION_ERROR", 
                        "SCHEDULE_EXACT_ALARM permission not granted. Required for Android 12+"
                    )
                }
            } else {
                // Android 11 and below don't require permission
                alarmManager.setExactAndAllowWhileIdle(
                    AlarmManager.RTC_WAKEUP,
                    triggerAtMs.toLong(),
                    pendingIntent
                )
                Log.d(TAG, "Scheduled exact alarm: id=$alarmId, triggerAt=$triggerAtMs")
                promise.resolve(true)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to schedule alarm: ${e.message}", e)
            promise.reject("ALARM_ERROR", "Failed to schedule alarm: ${e.message}", e)
        }
    }
    
    /**
     * Cancels a previously scheduled alarm.
     * 
     * @param alarmId The unique identifier used when scheduling the alarm
     * @param promise Promise that resolves to true on success, rejects on error
     */
    @ReactMethod
    fun cancelAlarm(alarmId: String, promise: Promise) {
        try {
            val alarmManager = reactApplicationContext
                .getSystemService(Context.ALARM_SERVICE) as AlarmManager
            
            // Create matching intent
            // Must match the action and component used during scheduling.
            val intent = Intent(reactApplicationContext, AlarmReceiver::class.java).apply {
                action = AlarmReceiver.ACTION_TIMER_ALARM
                putExtra(AlarmReceiver.EXTRA_ALARM_ID, alarmId)
            }
            
            // Create PendingIntent with same request code
            val pendingIntent = PendingIntent.getBroadcast(
                reactApplicationContext,
                alarmId.hashCode(),
                intent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            
            // Cancel the alarm
            alarmManager.cancel(pendingIntent)
            pendingIntent.cancel()
            
            Log.d(TAG, "Cancelled alarm: id=$alarmId")
            promise.resolve(true)
        } catch (e: Exception) {
            Log.e(TAG, "Failed to cancel alarm: ${e.message}", e)
            promise.reject("CANCEL_ERROR", "Failed to cancel alarm: ${e.message}", e)
        }
    }
    
    /**
     * Checks if the app can schedule exact alarms (Android 12+ only).
     * 
     * @param promise Promise that resolves to true if permission granted, false otherwise
     */
    @ReactMethod
    fun canScheduleExactAlarms(promise: Promise) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val alarmManager = reactApplicationContext
                    .getSystemService(Context.ALARM_SERVICE) as AlarmManager
                val canSchedule = alarmManager.canScheduleExactAlarms()
                Log.d(TAG, "Can schedule exact alarms: $canSchedule")
                promise.resolve(canSchedule)
            } else {
                // Android 11 and below don't require permission
                promise.resolve(true)
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to check alarm permission: ${e.message}", e)
            promise.reject("CHECK_ERROR", "Failed to check alarm permission: ${e.message}", e)
        }
    }
}
