const { AndroidConfig, withAndroidColors, withAndroidColorsNight, withAndroidStyles } = require('expo/config-plugins');

/**
 * Android's own pop-ups (the calendar, the time picker, Alert buttons) take
 * their colour from the theme's colorAccent, which is teal unless it is set.
 * `light` and `dark` follow the phone's setting, as those pop-ups do.
 */
module.exports = function withAndroidAccent(config, { light, dark }) {
  const setColor = (value) => (c) => {
    c.modResults = AndroidConfig.Colors.assignColorValue(c.modResults, { name: 'colorAccent', value });
    return c;
  };
  config = withAndroidColors(config, setColor(light));
  config = withAndroidColorsNight(config, setColor(dark));
  return withAndroidStyles(config, (c) => {
    c.modResults = AndroidConfig.Styles.assignStylesValue(c.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'colorAccent',
      value: '@color/colorAccent',
    });
    return c;
  });
};
