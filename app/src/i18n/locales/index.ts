// Every interface language except English (English is the key itself).
import ar from './ar';
import bn from './bn';
import de from './de';
import es from './es';
import fr from './fr';
import hi from './hi';
import id from './id';
import it from './it';
import ja from './ja';
import ko from './ko';
import nl from './nl';
import pl from './pl';
import pt from './pt';
import ptPT from './pt-PT';
import ru from './ru';
import th from './th';
import tr from './tr';
import uk from './uk';
import vi from './vi';
import zh from './zh';
import zhHant from './zh-Hant';

export const LOCALES: Record<string, Record<string, string>> = { ar, bn, de, es, fr, hi, id, it, ja, ko, nl, pl, pt, 'pt-PT': ptPT, ru, th, tr, uk, vi, zh, 'zh-Hant': zhHant };
