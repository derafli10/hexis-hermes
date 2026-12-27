import './src/polyfills';
import { registerRootComponent } from 'expo';
import { registerBackgroundNotificationHandler } from './src/services/NotificationService';
import { EventType } from '@notifee/react-native';

import App from './App';

// Register background notification handler
// This handles notification events when the app is in background or terminated
registerBackgroundNotificationHandler(async (type: EventType, detail: any) => {
  console.log('[Background] Notification event:', type, detail);

  // Handle notification actions in background
  if (detail.pressAction?.id === 'cancel') {
    console.log('[Background] User cancelled timer from notification');
    // TODO: Integrate with TimerEngine to handle cancellation
  } else if (detail.pressAction?.id === 'skip_break') {
    console.log('[Background] User skipped break from notification');
    // TODO: Integrate with TimerEngine to handle skip break
  }
});

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
