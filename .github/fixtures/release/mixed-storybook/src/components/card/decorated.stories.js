export default {
  title: 'Fixtures/JSX decorator',
  decorators: [
    (Story) => (
      <section data-jsx-decorator>
        <Story />
      </section>
    ),
  ],
};

export const Decorated = {
  render: () => <h2>Decorated fixture</h2>,
};
