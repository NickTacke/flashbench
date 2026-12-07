// bun imports these as text, or as a path to a file it embeds in the build
declare module "*.py" {
  const text: string;
  export default text;
}

declare module "*.txt" {
  const text: string;
  export default text;
}

declare module "*.bin" {
  const path: string;
  export default path;
}

declare module "*.hex" {
  const path: string;
  export default path;
}
