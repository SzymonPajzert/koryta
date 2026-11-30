/** The most rows one page of /api/nodes holds; a larger `limit` is cut to
 * it, while `total` still counts every match. The largest page the site
 * asks for is /eksploruj/autograf's 200; the tables page within it. */
export const NODE_PAGE_LIMIT = 200;
