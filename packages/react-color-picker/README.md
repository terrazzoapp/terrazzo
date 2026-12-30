# @terrazzo/react-color-picker

Pick colors using CSS Color Module 4, wide color gamut (WCG), and all supported web colorspaces using React and WebGL for monitor-accurate colors. Powered by 🌈 [Color.js](https://colorjs.io/).

`15 kB`, enforced by [size-limit](https://www.npmjs.com/package/size-limit)

[Try the interactive example](https://terrazzo.app/docs/components/color-picker/)

## Setup

```sh
pnpm add @terrazzo/react-color-picker @terrazzo/use-color @terrazzo/tiles colorjs.io@^0.7.1
```

```tsx
import ColorPicker from "@terrazzo/react-color-picker";
import useColor from "@terrazzo/use-color";

export default function Example() {
  const [color, setColor] = useColor("color(display-p3 0 0.3 1)");

  return <ColorPicker color={color} setColor={setColor} colorSpaces={["srgb", "oklch", "oklab"]} />;
}
```

### Styling

To use the default styles, import both `@terrazzo/tiles` and `@terrazzo/react-color-picker` CSS:

```diff
+ import "@terrazzo/tiles/all-components.css";
+ import "@terrazzo/react-color-picker/styles.css";
```

Or, you can copy both of those files manually into your own styling, and customize/delete what you don’t use.
