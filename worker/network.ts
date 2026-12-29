// En IPv6 cada conexión de internet recibe un bloque /64 entero: por eso cuenta el bloque y no la dirección.
export function networkOf(address: string) {
  if (!address.includes(':')) return address
  const [start, end] = address.split('::').map((part) => part.split(':'))
  const groups = end ? [...start, ...Array<string>(8 - start.length - end.length).fill('0'), ...end] : start
  return groups.slice(0, 4).join(':')
}
