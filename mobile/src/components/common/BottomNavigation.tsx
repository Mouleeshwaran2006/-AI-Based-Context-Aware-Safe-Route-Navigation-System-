import React from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePathname, useRouter } from 'expo-router';

const tabs = [
  {
    label: 'Home',
    path: '/',
    symbol: '⌂',
  },
  {
    label: 'Map',
    path: '/map',
    symbol: '◎',
  },
  {
    label: 'Safety',
    path: '/safety',
    symbol: '♡',
  },
];

export default function BottomNavigation() {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <View style={styles.container}>
      {tabs.map((tab) => {
        const active = pathname === tab.path;

        return (
          <Pressable
            key={tab.path}
            accessibilityRole="button"
            accessibilityLabel={tab.label}
            onPress={() => router.push(tab.path as never)}
            style={styles.tab}
          >
            <Text
              style={[
                styles.symbol,
                active && styles.activeText,
              ]}
            >
              {tab.symbol}
            </Text>

            <Text
              style={[
                styles.label,
                active && styles.activeText,
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E0E9E5',
    paddingTop: 10,
    paddingBottom: 12,
  },
  tab: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 70,
    gap: 4,
  },
  symbol: {
    color: '#82928B',
    fontSize: 23,
  },
  label: {
    color: '#82928B',
    fontSize: 11,
    fontWeight: '600',
  },
  activeText: {
    color: '#087F6B',
    fontWeight: '800',
  },
});
