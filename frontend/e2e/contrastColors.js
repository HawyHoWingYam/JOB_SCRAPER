function channels(color) {
  const match = /^rgba?\(([^)]+)\)$/.exec(color);
  if (!match) throw new Error(`Unsupported computed RGB color: ${color}`);
  const values = match[1].split(/[, /]+/).filter(Boolean).map(Number);
  if (values.length < 3 || values.length > 4 || values.some(value => !Number.isFinite(value)) ||
    values.slice(0, 3).some(value => value < 0 || value > 255) ||
    (values.length === 4 && (values[3] < 0 || values[3] > 1))) throw new Error(`Invalid RGB color: ${color}`);
  return [...values.slice(0, 3), values[3] ?? 1];
}

export function compositeColor(foreground, background) {
  const fg = channels(foreground);
  const bg = channels(background);
  if (bg[3] !== 1) throw new Error('Composite background must be opaque');
  return `rgb(${fg.slice(0, 3).map((value, index) => value * fg[3] + bg[index] * (1 - fg[3])).join(', ')})`;
}

export function contrastRatio(first, second) {
  const luminance = color => {
    const values = channels(color);
    if (values[3] !== 1) throw new Error('Contrast colors must be composited before measurement');
    const rgb = values.slice(0, 3).map(channel => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const values = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (values[1] + 0.05) / (values[0] + 0.05);
}

// Conservative stop combinations for the recovery panels' simple linear gradients.
// Unsupported painting is explicit; this is not a general page contrast scanner.
export function backgroundCandidates(layers) {
  let colors = ['rgb(255, 255, 255)'];
  for (const layer of layers) {
    if (layer.opacity !== '1' || layer.filter !== 'none') throw new Error('Unsupported surface effect');
    colors = colors.map(color => compositeColor(layer.color, color));
    if (layer.image === 'none') continue;
    if (!layer.image.startsWith('linear-gradient(')) throw new Error('Unsupported background image');
    const stops = layer.image.match(/rgba?\([^)]+\)/g);
    if (!stops?.length) throw new Error('Unsupported gradient colors');
    colors = colors.flatMap(color => stops.map(stop => compositeColor(stop, color)));
  }
  return colors;
}
