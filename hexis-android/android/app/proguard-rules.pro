# Add project specific ProGuard rules here.
# By default, the flags in this file are appended to flags specified
# in /usr/local/Cellar/android-sdk/24.3.3/tools/proguard/proguard-android.txt
# You can edit the include path and order by changing the proguardFiles
# directive in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# react-native-reanimated
-keep class com.swmansion.reanimated.** { *; }
-keep class com.facebook.react.turbomodule.** { *; }

# Add any project specific keep options here:

# Fix Room / WorkManager (Notifee) R8 reflection crash
-keep class * extends androidx.room.RoomDatabase { *; }
-keepnames class * extends androidx.room.RoomDatabase
-keep class androidx.work.** { *; }

# Keep Hexis native modules & MMKV
-keep class com.hexis.** { *; }
-keep class com.tencent.mmkv.** { *; }
