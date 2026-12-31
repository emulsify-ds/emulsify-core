import template from './page.twig';

export default { title: 'Previews/Page' };

export const Default = {
  render: () => template({ label: 'Preview' }),
};
