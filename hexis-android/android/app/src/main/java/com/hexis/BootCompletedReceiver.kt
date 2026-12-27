package com.hexis

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.util.Log

/**
 * BootCompletedReceiver restores active timer sessions after device reboot.
 * 
 * When the device boots, this receiver checks SharedPreferences for an active
 * timer session. If found, it launches MainActivity with a RESTORE_TIMER action,
 * allowing the app to resume the timer at the correct position in the cycle.
 * 
 * This ensures timer continuity across reboots, satisfying the timer hardening
 * requirements for reliability under all Android power states.
 * 
 * Requirements: FR-5 (Timer Hardening), FR-14 (Late Start Recovery), NFR-Reliability
 * Design: Native Integration §11.1 (BootCompletedReceiver)
 */
class BootCompletedReceiver : BroadcastReceiver() {
    
    companion object {
        private const val TAG = "BootCompletedReceiver"
        private const val SHARED_PREFS_NAME = "timer_state"
        private const val KEY_SESSION_ID = "session_id"
        private const val KEY_STATE = "state"
        
        const val ACTION_RESTORE_TIMER = "com.hexis.RESTORE_TIMER"
    }
    
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) {
            Log.w(TAG, "Received non-boot intent: ${intent.action}")
            return
        }
        
        Log.d(TAG, "Device booted, checking for active timer session")
        
        // Read SharedPreferences to detect active session
        val sharedPreferences: SharedPreferences = context.getSharedPreferences(
            SHARED_PREFS_NAME,
            Context.MODE_PRIVATE
        )
        
        val sessionId = sharedPreferences.getString(KEY_SESSION_ID, null)
        val state = sharedPreferences.getString(KEY_STATE, null)
        
        if (sessionId.isNullOrEmpty() || state.isNullOrEmpty()) {
            Log.d(TAG, "No active session found, skipping restoration")
            return
        }
        
        // Check if state indicates an active session that needs restoration
        val shouldRestore = when (state) {
            "RUNNING_FOCUS", "RUNNING_BREAK", "IDLE" -> true
            "PLANNED", "INTERRUPTED" -> false
            else -> false
        }
        
        if (!shouldRestore) {
            Log.d(TAG, "Session state '$state' does not require restoration")
            return
        }
        
        Log.i(TAG, "Active session detected (sessionId=$sessionId, state=$state), launching app")
        
        // Launch MainActivity with RESTORE_TIMER action
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            action = ACTION_RESTORE_TIMER
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra("sessionId", sessionId)
            putExtra("state", state)
        }
        
        try {
            context.startActivity(launchIntent)
            Log.d(TAG, "MainActivity launched successfully for timer restoration")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to launch MainActivity: ${e.message}", e)
        }
    }
}
