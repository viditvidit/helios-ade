export function isRasterImageData(value: unknown): value is string {
  return typeof value === "string" && value.length <= 23_000_000 &&
    /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/]+={0,2}$/i.test(value)
}
