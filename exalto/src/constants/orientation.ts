import type { ModalProps } from 'react-native';

/**
 * Every Modal passes this. On iOS a Modal is portrait-only unless told otherwise, so opening one on an
 * iPad held sideways would turn the screen. iPhone stays portrait anyway: its Info.plist allows only that.
 */
export const ALL_ORIENTATIONS: ModalProps['supportedOrientations'] = ['portrait', 'portrait-upside-down', 'landscape-left', 'landscape-right'];
