import { supabase } from '@/lib/supabase';

import { cleanTesterCode, parseTesterAnswer, type TesterResult } from './launch-logic';

/**
 * Tester-Code einlösen (Skript 20261215090000_tester_code.sql). Danach ist das Konto sofort freigeschaltet
 * und hat Pro bis zum Datum des Codes – außer es gibt schon ein bezahltes Abo oder mehr.
 */
export async function redeemTesterCode(code: string): Promise<TesterResult> {
  const clean = cleanTesterCode(code);
  if (!clean) return { ok: false, error: 'Bitte gib deinen Tester-Code ein.' };
  try {
    const { data, error } = await supabase.rpc('redeem_tester_code', { p_code: clean });
    return parseTesterAnswer(data, error);
  } catch {
    return parseTesterAnswer(null, { message: 'network' });
  }
}
