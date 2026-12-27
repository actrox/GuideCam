let counter = 0;

export function idForPhoto(): string {
  counter += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `photo_${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}
