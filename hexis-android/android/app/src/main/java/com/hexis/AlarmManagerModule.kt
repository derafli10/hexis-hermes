package com.hexis

import android.app.AlarmManager
import android.content.Context
import android.os.Build
import android.util.Log
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * AlarmManagerModule provides exact alarm scheduling for timer transitions.
 * 
 * Scheduling itself is in TimerAlarmScheduler, shared with the native code.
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
        if (TimerAlarmScheduler.schedule(reactApplicationContext, alarmId, triggerAtMs.toLong())) {
            promise.resolve(true)
        } else {
            promise.reject("ALARM_ERROR", "Failed to schedule alarm: $alarmId")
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
            TimerAlarmScheduler.cancel(reactApplicationContext, alarmId)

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
