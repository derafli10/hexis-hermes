package com.hexis

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Handles Jalankan and Batalkan on the prompt, without opening the app. */
class ScheduledFocusReceiver : BroadcastReceiver() {

    companion object {
        const val ACTION_START = "com.hexis.SCHEDULED_FOCUS_START"
        const val ACTION_CANCEL = "com.hexis.SCHEDULED_FOCUS_CANCEL"
        const val EXTRA_KEY = "key"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val key = intent.getStringExtra(EXTRA_KEY) ?: return

        when (intent.action) {
            ACTION_START -> ScheduledFocusManager.onStartPressed(context, key)
            ACTION_CANCEL -> ScheduledFocusManager.onCancelPressed(context, key)
        }
    }
}
