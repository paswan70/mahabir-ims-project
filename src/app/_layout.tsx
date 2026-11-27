import { DarkTheme, DefaultTheme, ThemeProvider, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { MahabirAiWidget } from '../components/mahabir-ai-widget';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();

  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="dashboard" />
        <Stack.Screen name="stock" />
        <Stack.Screen name="ims-stock" />
        <Stack.Screen name="items" />
        <Stack.Screen name="qr-scaner" />
        <Stack.Screen name="generate-qr" />
        <Stack.Screen name="tasks" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="users" />
      </Stack>
      <MahabirAiWidget />
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
