package com.hexis

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import java.lang.ref.WeakReference

/** JavaScript access to [ScheduledFocusManager]. See scheduledFocus.ts. */
class ScheduledFocusModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    companion object {
        private const val EVENT_STARTED = "HexisScheduledFocusStarted"

        private var active: WeakReference<ReactApplicationContext>? = null

        /** Tell an open app that a session started. A closed app finds out on start. */
        fun notifySessionStarted() {
            active?.get()
                ?.takeIf { it.hasActiveReactInstance() }
                ?.emitDeviceEvent(EVENT_STARTED, null)
        }
    }

    init {
        active = WeakReference(reactContext)
    }

    override fun getName(): String = "ScheduledFocusModule"

    @ReactMethod
    fun syncSchedule(blocksJson: String, promise: Promise) = settle(promise) {
        ScheduledFocusManager.sync(
            reactApplicationContext,
            ScheduledFocusStore.blocksFromJson(blocksJson)
        )
    }

    @ReactMethod
    fun setKeepAlive(enabled: Boolean, promise: Promise) = settle(promise) {
        KeepAliveService.setEnabled(reactApplicationContext, enabled)
    }

    @ReactMethod
    fun markStarted(blockId: String, promise: Promise) = settle(promise) {
        ScheduledFocusManager.markStarted(reactApplicationContext, blockId)
    }

    @ReactMethod
    fun readSessions(promise: Promise) = settle(promise) {
        ScheduledFocusManager.sessionsJson(reactApplicationContext)
    }

    @ReactMethod
    fun acknowledgeSessions(ids: ReadableArray, promise: Promise) = settle(promise) {
        ScheduledFocusManager.acknowledgeSessions(
            reactApplicationContext,
            List(ids.size()) { ids.getString(it) }.filterNotNull().toSet()
        )
    }

    private fun settle(promise: Promise, work: () -> Any?) {
        try {
            val result = work()
            promise.resolve(if (result is Unit) null else result)
        } catch (e: Exception) {
            promise.reject("SCHEDULED_FOCUS_ERROR", e.message, e)
        }
    }
}
