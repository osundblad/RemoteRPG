package se.eris.rrpg.remoterpg.dto;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import org.jspecify.annotations.Nullable;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.util.List;

/**
 * A list of a request that holds at most {@link #max} elements, none of them null unless {@link #nulls}, and none that
 * is a text longer than {@link #maxLength}; null is fine. It is one check of the whole list, which looks at how many
 * there are first and ends at the first that is wrong. Constraints on the elements ({@code List<@NotNull UUID>}) are
 * not used: the validator checks all of them, however many there are, and compares each violation with the others, so
 * that a list of wrong elements costs time that grows with the square of its length.
 */
@Target({ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = ShortList.Check.class)
public @interface ShortList {

    /** The most elements. */
    int max();

    /** The longest a text in it may be. */
    int maxLength() default Integer.MAX_VALUE;

    /** Whether an element may be null. */
    boolean nulls() default false;

    String message() default "must hold at most {max} elements, none of them missing or too long";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};

    /** Checks the list. */
    final class Check implements ConstraintValidator<ShortList, List<?>> {

        private ShortList limits;

        @Override
        public void initialize(ShortList limits) {
            this.limits = limits;
        }

        @Override
        public boolean isValid(@Nullable List<?> list, ConstraintValidatorContext context) {
            return list == null || list.size() <= limits.max() && list.stream().allMatch(this::fits);
        }

        private boolean fits(@Nullable Object element) {
            return element == null ? limits.nulls()
                    : !(element instanceof CharSequence text) || text.length() <= limits.maxLength();
        }
    }
}
