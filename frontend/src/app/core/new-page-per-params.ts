import { ActivatedRouteSnapshot, BaseRouteReuseStrategy, Params } from '@angular/router';

/** Route data asking for a new page whenever the route's parameters change (see {@link NewPagePerParams}). */
export const NEW_PAGE_PER_PARAMS = { newPagePerParams: true };

/**
 * Angular keeps a page when only its route's parameters change ("/generator/a" to "/generator/b"). A page that reads
 * its parameters once, and holds drafts and loads for them, asks with {@link NEW_PAGE_PER_PARAMS} to be made anew
 * instead, so nothing of the one before stays. Every other route is kept as Angular keeps it.
 */
export class NewPagePerParams extends BaseRouteReuseStrategy {
  override shouldReuseRoute(
    future: ActivatedRouteSnapshot,
    current: ActivatedRouteSnapshot,
  ): boolean {
    if (!super.shouldReuseRoute(future, current)) {
      return false;
    }
    return future.data['newPagePerParams'] !== true || sameParams(future.params, current.params);
  }
}

function sameParams(a: Params, b: Params): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
