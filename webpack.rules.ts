import type { ModuleOptions } from 'webpack';

/**
 * What ts-loader leaves alone: other packages and the build's own output.
 * The offlane-core package is TypeScript (its shared code and the tool
 * catalogue), so it is compiled like the app's own files.
 */
export const typeScriptExclude =
  /(node_modules[/\\](?!offlane-core[/\\])|\.webpack)/;

export const rules: Required<ModuleOptions>['rules'] = [
  // Add support for native node modules
  {
    // We're specifying native_modules in the test because the asset relocator loader generates a
    // "fake" .node file which is really a cjs file.
    test: /native_modules[/\\].+\.node$/,
    use: 'node-loader',
  },
  {
    test: /[/\\]node_modules[/\\].+\.(m?js|node)$/,
    parser: { amd: false },
    use: {
      loader: '@vercel/webpack-asset-relocator-loader',
      options: {
        outputAssetBase: 'native_modules',
      },
    },
  },
  {
    test: /\.tsx?$/,
    exclude: typeScriptExclude,
    use: {
      loader: 'ts-loader',
      options: {
        transpileOnly: true,
        allowTsInNodeModules: true,
      },
    },
  },
];
