/** The name of a thing in the middle of a sentence: small, unless it is all capitals like TV. */
export const plain = (d: { name: string }): string => (d.name === d.name.toUpperCase() ? d.name : d.name[0].toLowerCase() + d.name.slice(1));
