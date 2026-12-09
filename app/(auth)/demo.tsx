import React from 'react';
import { StyleSheet, View } from 'react-native';
import { IconButton } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { colors, headerButtonColor } from '../../src/constants/theme';

// A portrait screen recording, under two minutes, bundled with the app (about
// 4 MB) so it plays offline and needs nowhere to host it.
const DEMO = require('../../assets/ilmtrack-demo.mp4');

/**
 * The demo video, full screen over How ilmTrack works. Starts playing when it
 * opens; the X (or Android back) returns to the sheet.
 */
export default function DemoScreen() {
  const player = useVideoPlayer(DEMO, (p) => p.play());

  return (
    <View style={styles.container}>
      <StatusBar style="light" />
      <VideoView
        player={player}
        style={styles.video}
        contentFit="contain"
        nativeControls
        allowsPictureInPicture={false}
      />
      <SafeAreaView edges={['top']} style={styles.top} pointerEvents="box-none">
        <IconButton
          icon="close"
          iconColor={headerButtonColor}
          containerColor={colors.scrim}
          size={24}
          onPress={() => router.back()}
          accessibilityLabel="Close"
        />
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.video,
  },
  video: {
    flex: 1,
  },
  top: {
    position: 'absolute',
    top: 0,
    right: 0,
    padding: 8,
  },
});
