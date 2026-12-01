/** Le message d'erreur d'un moteur indique-t-il un solde ou des crédits épuisés ? (client et serveur) */
export function looksLikeNoCredits(status: number | undefined, text: string): boolean {
  if (status === 402) return true
  return /insufficient (?:credits?|balance|funds)|not enough (?:credits|balance|funds)|out of credits|no credits left|credits? (?:exhausted|limit reached)|balance (?:is )?(?:too low|insufficient)|top[ -]?up your (?:balance|account|credits)|payment required|quota exceeded|crédits? (?:\S+ )?épuisés?/i.test(text)
}
