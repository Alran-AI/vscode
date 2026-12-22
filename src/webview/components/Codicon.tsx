/** An editor codicon, for the pages that still show the host's tree icons. */
export function Icon({ name, spin }: { readonly name: string; readonly spin?: boolean }) {
  return <i class={`codicon codicon-${name}${spin ? ' codicon-modifier-spin' : ''}`} aria-hidden="true" />;
}
