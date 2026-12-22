# Display-name look-alikes

Makes `src/main/resources/display-name-lookalikes.txt`, the table of look-alike letters that the admin-name rule of
display names reads (`DisplayNames.plain`): which characters read as a plain letter or digit, so that a name such as
one spelled with Lisu or Cherokee letters cannot pass for "admin", "root" or "staff". The table is generated, never
edited by hand; make it again when Unicode publishes new confusables data or the JDK moves to a new Unicode version.

1. Download `https://www.unicode.org/Public/security/latest/confusables.txt` into a new, empty folder of its own (it
   is data from outside: nothing is run from that folder).
2. Parse it into a plain ASCII list, which checks every field and stops on anything odd:
   `python3 -I tools/display-name-lookalikes/parse_confusables.py <folder>/confusables.txt <scratch>/protos.txt`
3. Build the table with the JDK the app runs on (the character names and case folding are the JDK's; a test checks
   that the table says the `java.version` of `pom.xml`):
   `java tools/display-name-lookalikes/Gen.java <scratch>/protos.txt src/main/resources/display-name-lookalikes.txt
   tools/display-name-lookalikes/header.txt`. Without that JDK here, run it in the Dockerfile's build image, with no
   network: `docker run --rm --network none -v "$PWD/tools/display-name-lookalikes:/tools:ro" -v "<scratch>:/gen"
   -w /gen <the Dockerfile's eclipse-temurin JDK image> java -cp /tools /tools/Gen.java /gen/protos.txt
   /gen/display-name-lookalikes.txt /tools/header.txt`, then copy the table into `src/main/resources/`.
4. Run `DisplayNamesTests` and `DisplayNameKeyMigrationTests`, and look over the table's diff.

A changed table changes which stored names count as admin-like, not their keys: names already stored stay as they
are, and the rule applies when a name is set or changed.
