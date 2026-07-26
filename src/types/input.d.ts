/**
 * The `input` package ships no type declarations and has no @types package.
 * Only the three prompts the login flow actually uses are declared here.
 */
declare module 'input' {
  interface InputPrompts {
    text(message: string, options?: { default?: string }): Promise<string>;
    password(message: string, options?: { default?: string }): Promise<string>;
    confirm(message: string, options?: { default?: boolean }): Promise<boolean>;
    select(message: string, choices: readonly string[]): Promise<string>;
  }

  const input: InputPrompts;
  export default input;
}
