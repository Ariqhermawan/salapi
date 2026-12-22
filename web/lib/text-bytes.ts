/** The space a text takes on Stellar: the cause contracts and the server count UTF-8 bytes, so a letter with an accent or
 *  an emoji takes more than one. Create and Edit measure titles with it, so a title that passes here is accepted there. */
export function textBytes(value: string): number {
  return new TextEncoder().encode(value).length;
}
