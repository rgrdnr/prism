import { holdAwake, isStayingAwake, setStayAwake, subscribeStayAwake } from '../stayAwake';

describe('holdAwake (fork: TV player keeps the screen awake)', () => {
  afterEach(() => setStayAwake(false));

  it('keeps the screen awake until released, and tells listeners once each way', () => {
    const changes: boolean[] = [];
    const off = subscribeStayAwake(() => changes.push(isStayingAwake()));
    const release = holdAwake();
    expect(isStayingAwake()).toBe(true);
    release();
    release(); // a second release is a no-op
    expect(isStayingAwake()).toBe(false);
    expect(changes).toEqual([true, false]);
    off();
  });

  it("is independent of the schedule's switch", () => {
    const release = holdAwake();
    setStayAwake(true);
    setStayAwake(false); // the switch ends while the TV still plays
    expect(isStayingAwake()).toBe(true);
    release();
    expect(isStayingAwake()).toBe(false);
  });

  it('stays awake while any one of several holds remains', () => {
    const a = holdAwake();
    const b = holdAwake();
    a();
    expect(isStayingAwake()).toBe(true);
    b();
    expect(isStayingAwake()).toBe(false);
  });
});
