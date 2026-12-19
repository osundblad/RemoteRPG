package se.eris.rrpg.remoterpg.service;

import org.jspecify.annotations.NonNull;
import org.jspecify.annotations.Nullable;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * The rules for the names people are shown by (see AccessControl.md): a user's display name, and a guest's name in a
 * campaign. A name is trimmed and 1-{@value #MAX_LENGTH} characters long. A name that looks like an admin's is only
 * for admins and superadmins, so nobody else can pass for one: it holds admin (so also administrator, superadmin) or
 * moderator anywhere, or staff, root or system as a word, also when disguised with accents, lookalike digits, signs
 * or Cyrillic and Greek letters, or spaces between the letters.
 */
public final class DisplayNames {

    public static final int MAX_LENGTH = 50;

    /** Found anywhere in the name's letters, spaces and signs left out: "a d m i n" and "SuperAdmin" are caught. */
    private static final Set<String> ANYWHERE = Set.of("admin", "moderator");
    /** Found as a word only, as they are inside ordinary names: Staffan, Grootbeard, Ecosystem. */
    private static final Set<String> WORDS = Set.of("staff", "root", "system");
    private static final Pattern MARKS = Pattern.compile("\\p{M}+");
    private static final Pattern NOT_LETTERS = Pattern.compile("[^a-z]+");

    private DisplayNames() {
    }

    /**
     * The name as people see it ({@link VisibleText}: no control or direction characters, nothing that shows as nothing
     * at its ends).
     *
     * @throws org.springframework.web.server.ResponseStatusException 400 when it is empty or too long
     */
    public static String clean(@Nullable String name) {
        String trimmed = VisibleText.cleaned(name);
        if (trimmed.isEmpty() || trimmed.length() > MAX_LENGTH) {
            throw Errors.badRequest("A name has 1-" + MAX_LENGTH + " characters");
        }
        return trimmed;
    }

    /** Whether the name looks like an admin's (see the class description). */
    public static boolean looksLikeAdmin(String name) {
        String plain = plain(name);
        String letters = NOT_LETTERS.matcher(plain).replaceAll("");
        if (ANYWHERE.stream().anyMatch(letters::contains)) {
            return true;
        }
        for (String word : NOT_LETTERS.split(plain)) {
            if (WORDS.contains(word)) {
                return true;
            }
        }
        return false;
    }

    /**
     * The name cleaned, refused (400) when it looks like an admin's and the person it is for is not an admin: for a
     * guest's name, and a user's display name.
     */
    public static String checked(String name, boolean forAnAdmin) {
        String cleaned = clean(name);
        if (!forAnAdmin && looksLikeAdmin(cleaned)) {
            throw Errors.badRequest("Names that look like an admin's are only for admins");
        }
        return cleaned;
    }

    /**
     * Lower case, accents taken off, and digits, signs and Cyrillic and Greek letters that stand in for Latin letters
     * turned into those letters.
     */
    static @NonNull String plain(@Nullable String name) {
        String decomposed = Normalizer.normalize(name == null ? "" : name, Normalizer.Form.NFKD);
        String unaccented = MARKS.matcher(decomposed).replaceAll("").toLowerCase(Locale.ROOT);
        StringBuilder plain = new StringBuilder(unaccented.length());
        for (char c : unaccented.toCharArray()) {
            plain.append(switch (c) {
                case '4', '@' -> 'a';
                case '1', '!', '|' -> 'i';
                case '0' -> 'o';
                case '3' -> 'e';
                case '5', '$' -> 's';
                case '7' -> 't';
                // Cyrillic and Greek letters that look like Latin ones (lower case, as the name is by now)
                case 'а', 'α' -> 'a';
                case 'ԁ' -> 'd';
                case 'е', 'ё', 'є', 'ε' -> 'e';
                case 'і', 'ї', 'ӏ', 'ι', 'ί' -> 'i';
                case 'ј' -> 'j';
                case 'к', 'κ' -> 'k';
                case 'м' -> 'm';
                case 'н', 'η' -> 'n';
                case 'о', 'ο', 'ό', 'σ' -> 'o';
                case 'р', 'ρ' -> 'p';
                case 'г' -> 'r';
                case 'ѕ' -> 's';
                case 'т', 'τ' -> 't';
                case 'с', 'ϲ' -> 'c';
                case 'у', 'γ' -> 'y';
                case 'х', 'χ' -> 'x';
                case 'ν' -> 'v';
                case 'υ', 'μ' -> 'u';
                default -> c;
            });
        }
        return plain.toString();
    }
}
