declare module "*.css" {}
declare module "*.svg" {
  const url: string;
  export default url;
}
// The module loader factory supplies the bundled styles when the client loads.
declare const workbenchStyles: string;
