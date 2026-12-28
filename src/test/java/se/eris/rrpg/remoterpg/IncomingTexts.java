package se.eris.rrpg.remoterpg;

import jakarta.validation.constraints.Size;
import org.springframework.beans.factory.annotation.AnnotatedBeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;
import org.springframework.messaging.handler.annotation.Payload;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.RequestBody;
import se.eris.rrpg.remoterpg.dto.ShortList;

import java.lang.reflect.AnnotatedElement;
import java.lang.reflect.AnnotatedParameterizedType;
import java.lang.reflect.AnnotatedType;
import java.lang.reflect.Method;
import java.lang.reflect.Parameter;
import java.lang.reflect.RecordComponent;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Every text a client can send in a body, of a request or of a board command: the text components of the records the
 * handlers take, and of the records in those, each as "Record.component" with its {@code @Size} maximum, or the
 * {@link ShortList#maxLength} of the list it is in, or null when it has none there.
 */
final class IncomingTexts {

    private static final String APP = "se.eris.rrpg.remoterpg";

    private final Map<String, Integer> texts = new TreeMap<>();
    private final Set<Class<?>> seen = new HashSet<>();

    private IncomingTexts() {
    }

    static Map<String, Integer> all() {
        IncomingTexts found = new IncomingTexts();
        var scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(Controller.class));
        scanner.findCandidateComponents(APP).stream().map(AnnotatedBeanDefinition.class::cast)
                .map(controller -> load(controller.getMetadata().getClassName()))
                .flatMap(controller -> Arrays.stream(controller.getDeclaredMethods()))
                .map(Method::getParameters).flatMap(Arrays::stream)
                .filter(p -> p.isAnnotationPresent(RequestBody.class) || p.isAnnotationPresent(Payload.class))
                .forEach(found::add);
        return found.texts;
    }

    private void add(Parameter body) {
        add(body.getAnnotatedType(), body, "body of " + body.getDeclaringExecutable().getName());
    }

    private void add(AnnotatedType type, AnnotatedElement where, String name) {
        if (type instanceof AnnotatedParameterizedType generic) {
            for (AnnotatedType argument : generic.getAnnotatedActualTypeArguments()) {
                add(argument, argument, name + "[]");
            }
        } else if (type.getType() instanceof Class<?> plain) {
            if (plain.isRecord() && plain.getName().startsWith(APP)) {
                if (seen.add(plain)) {
                    for (RecordComponent c : plain.getRecordComponents()) {
                        String component = simpleName(plain) + "." + c.getName();
                        add(c.getAnnotatedType(), c.getAccessor(), component);
                        ShortList list = shortList(plain, c);
                        if (list != null && list.maxLength() != Integer.MAX_VALUE) {
                            texts.put(component + "[]", list.maxLength());
                        }
                    }
                }
            } else if (isText(plain)) {
                Size size = where.getAnnotation(Size.class);
                size = size == null ? type.getAnnotation(Size.class) : size;
                texts.put(name, size == null || size.max() == Integer.MAX_VALUE ? null : size.max());
            }
        }
    }

    /** What a record says of a list it holds, on the field, where the validator reads it. */
    private static ShortList shortList(Class<?> type, RecordComponent component) {
        try {
            return type.getDeclaredField(component.getName()).getAnnotation(ShortList.class);
        } catch (NoSuchFieldException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Texts, and what is read as one or holds any (a JSON tree, an object of any kind). */
    private static boolean isText(Class<?> type) {
        return CharSequence.class.isAssignableFrom(type) || type == Object.class
                || type.getName().startsWith("tools.jackson.");
    }

    private static String simpleName(Class<?> type) {
        return type.getName().substring(type.getPackageName().length() + 1).replace('$', '.');
    }

    private static Class<?> load(String name) {
        try {
            return Class.forName(name);
        } catch (ClassNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }
}
