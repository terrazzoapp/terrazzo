import useColor from '@terrazzo/use-color';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import ColorPicker from '../dist/index.js';

function Example() {
  const [color, setColor] = useColor('#4856cf');
  return <ColorPicker color={color} setColor={setColor} colorSpaces={['srgb', 'oklch', 'oklab']} />;
}

test('the built picker shares color spaces with useColor', () => {
  render(<Example />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: '#ff0000' } });
  expect(input).toHaveValue('rgb(100% 0% 0%)');
});
