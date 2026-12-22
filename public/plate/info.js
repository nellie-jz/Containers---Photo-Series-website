// The lines shown beside an opened plate. A line left empty on the admin page
// uses the text here.
const DEFAULTS = {
  year: "2026",
  edition: "Edition of 5",
  dimensions: '10" × 21"',
  material: "Inkjet archival prints in magnetic acrylic block and wood frames with museum glass and aluminum hardware",
  price: "$800",
};

export const defaultInfo = (number) => ({ name: `Container ${String(number).padStart(2, "0")}`, ...DEFAULTS });

// Everything there is to show about a plate, with the gaps filled in.
export function plateInfo(photo, position) {
  const filled = Object.entries(photo.info ?? {}).filter(([, value]) => value);
  return { ...defaultInfo(photo.fileNumber ?? position), ...Object.fromEntries(filled) };
}
