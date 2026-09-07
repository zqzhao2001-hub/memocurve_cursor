import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useEffect } from 'react';
import {
  useNotificationListener,
  loadNotificationSettings,
  scheduleDailyReminder,
} from '../services/notifications';
import { reviewRetryQueue } from '../services/reviewRetryQueue';

export default function RootLayout() {
  const scheme = useColorScheme();

  // Register notification tap handler
  useNotificationListener();

  // Re-apply saved notification schedule on app launch
  useEffect(() => {
    loadNotificationSettings().then(({ enabled, hour, minute }) => {
      if (enabled) scheduleDailyReminder(hour, minute);
    });
    // Flush any pending reviews from previous offline sessions
    reviewRetryQueue.init();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="upload"
          options={{
            presentation: 'modal',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="session"
          options={{
            presentation: 'fullScreenModal',
            headerShown: false,
          }}
        />
        <Stack.Screen
          name="deck/[id]"
          options={{ headerShown: false }}
        />
        <Stack.Screen
          name="settings"
          options={{ presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen
          name="card/new"
          options={{ presentation: 'modal', headerShown: false }}
        />
        <Stack.Screen
          name="card/[id]/edit"
          options={{ presentation: 'modal', headerShown: false }}
        />
      </Stack>
    </GestureHandlerRootView>
  );
}
