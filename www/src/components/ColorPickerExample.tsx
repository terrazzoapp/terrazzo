import ColorPicker from '@terrazzo/react-color-picker';
import useColor from '@terrazzo/use-color';

export default function ColorPickerExample() {
  const [color, setColor] = useColor('#4856cf');

  return (
    <div style={{ maxWidth: '24rem' }}>
      <ColorPicker color={color} setColor={setColor} colorSpaces={['srgb', 'oklch', 'oklab']} />
      <p>
        CSS value <code>{color.css}</code>
      </p>
    </div>
  );
}
